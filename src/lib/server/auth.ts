import type { DatabaseSslMode } from './config';
import { writeAuditEvent } from './audit';
import { getAuth } from './auth-instance';
import { LOGIN_FAILURE_LIMIT, LOGIN_WINDOW_SECONDS, loginThrottleKey } from './auth-policy';
import { getSharedPool } from './db/pool';

export interface AdminSignInCredentials {
  email: string;
  password: string;
}

export interface AdminSignInContext {
  clientAddress: string;
  userAgent?: string | null;
}

export type AdminSignInResult =
  | { status: 'authenticated'; userId: string; sessionId: string; token: string }
  | { status: 'invalid' }
  | { status: 'throttled' };

export type AdminSessionResult =
  | {
      status: 'authenticated';
      userId: string;
      email: string;
      sessionId: string;
      createdAt: string;
      expiresAt: string;
    }
  | { status: 'anonymous' };

function requestHeaders(context: AdminSignInContext): Headers {
  const headers = new Headers();
  headers.set('x-forwarded-for', context.clientAddress);
  if (context.userAgent) {
    headers.set('user-agent', context.userAgent);
  }
  return headers;
}

export async function signInAdmin(
  databaseUrl: string,
  credentials: AdminSignInCredentials,
  context: AdminSignInContext,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<AdminSignInResult> {
  const email = credentials.email.trim().toLowerCase();
  const throttleKey = loginThrottleKey(email, context.clientAddress);
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });

  const attempt = await pool.query<{ failure_count: number }>(
    `INSERT INTO login_failures (throttle_key, failure_count, window_started_at, updated_at)
     VALUES ($1, 1, now(), now())
     ON CONFLICT (throttle_key) DO UPDATE SET
       failure_count = CASE
         WHEN login_failures.window_started_at <= now() - ($2::int * interval '1 second') THEN 1
         ELSE login_failures.failure_count + 1
       END,
       window_started_at = CASE
         WHEN login_failures.window_started_at <= now() - ($2::int * interval '1 second') THEN now()
         ELSE login_failures.window_started_at
       END,
       updated_at = now()
     RETURNING failure_count`,
    [throttleKey, LOGIN_WINDOW_SECONDS],
  );

  if (Number(attempt.rows[0]?.failure_count) > LOGIN_FAILURE_LIMIT) {
    await writeAuditEvent(pool, {
      action: 'auth.sign_in.throttled',
      entity: 'session',
      metadata: { email, clientAddress: context.clientAddress },
    });
    return { status: 'throttled' };
  }

  let signedIn: { token?: string; user?: { id?: string } };
  try {
    signedIn = (await getAuth(databaseUrl, databaseSsl).api.signInEmail({
      body: { email, password: credentials.password },
      headers: requestHeaders(context),
    })) as { token?: string; user?: { id?: string } };
  } catch {
    await writeAuditEvent(pool, {
      action: 'auth.sign_in.failed',
      entity: 'session',
      metadata: { email, clientAddress: context.clientAddress },
    });
    return { status: 'invalid' };
  }

  const token = signedIn.token;
  const userId = signedIn.user?.id;
  if (!token || !userId) {
    await writeAuditEvent(pool, {
      action: 'auth.sign_in.failed',
      entity: 'session',
      metadata: { email, clientAddress: context.clientAddress },
    });
    return { status: 'invalid' };
  }

  const profile = await pool.query<{ disabled: boolean }>(
    'SELECT disabled FROM admin_profiles WHERE user_id = $1',
    [userId],
  );
  if (!profile.rows[0] || profile.rows[0].disabled) {
    await pool.query('DELETE FROM sessions WHERE token = $1', [token]);
    await writeAuditEvent(pool, {
      action: 'auth.sign_in.failed',
      actorUserId: userId,
      entity: 'session',
      metadata: { email, clientAddress: context.clientAddress },
    });
    return { status: 'invalid' };
  }

  const session = await pool.query<{ id: string }>('SELECT id FROM sessions WHERE token = $1', [
    token,
  ]);
  const sessionId = session.rows[0]?.id;
  if (!sessionId) {
    await writeAuditEvent(pool, {
      action: 'auth.sign_in.failed',
      actorUserId: userId,
      entity: 'session',
      metadata: { email, clientAddress: context.clientAddress },
    });
    return { status: 'invalid' };
  }

  await pool.query('UPDATE sessions SET ip_address = $2, user_agent = $3 WHERE token = $1', [
    token,
    context.clientAddress,
    context.userAgent ?? null,
  ]);
  await pool.query('DELETE FROM login_failures WHERE throttle_key = $1', [throttleKey]);
  await writeAuditEvent(pool, {
    action: 'auth.sign_in.succeeded',
    actorUserId: userId,
    entity: 'session',
    metadata: { email, clientAddress: context.clientAddress },
  });

  return { status: 'authenticated', userId, sessionId, token };
}

export async function resolveAdminSession(
  databaseUrl: string,
  token: string,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<AdminSessionResult> {
  if (!token) {
    return { status: 'anonymous' };
  }
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const result = await pool.query<{
    session_id: string;
    user_id: string;
    email: string;
    created_at: string;
    expires_at: string;
  }>(
    `SELECT s.id AS session_id, s.user_id, u.email,
            to_char(s.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
            to_char(s.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS expires_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     JOIN admin_profiles p ON p.user_id = u.id
     WHERE s.token = $1 AND s.expires_at > now() AND p.disabled = false
     LIMIT 1`,
    [token],
  );
  const row = result.rows[0];
  if (!row) {
    return { status: 'anonymous' };
  }
  return {
    status: 'authenticated',
    userId: row.user_id,
    email: row.email,
    sessionId: row.session_id,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

export async function signOutAdmin(
  databaseUrl: string,
  token: string,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<void> {
  if (!token) {
    return;
  }
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const session = await pool.query<{ user_id: string; email: string }>(
    `SELECT s.user_id, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = $1`,
    [token],
  );
  const row = session.rows[0];
  if (!row) {
    return;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM sessions WHERE user_id = $1', [row.user_id]);
    await writeAuditEvent(client, {
      action: 'auth.sign_out',
      actorUserId: row.user_id,
      entity: 'session',
      metadata: { email: row.email },
    });
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
