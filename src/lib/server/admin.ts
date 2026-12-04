import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { writeAuditEvent } from './audit';
import { getAuth } from './auth-instance';
import type { DatabaseSslMode } from './config';
import { getSharedPool } from './db/pool';

export interface CreateAdminAccountInput {
  email: string;
  password: string;
}

export interface AdminAccount {
  id: string;
  email: string;
}

function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

function assertCredentials(email: string, password?: string): void {
  if (!email) {
    throw new Error('Admin email is required');
  }
  if (password !== undefined && password.length === 0) {
    throw new Error('Admin password is required');
  }
}

async function findAdmin(
  database: Pool,
  email: string,
): Promise<{ id: string; email: string } | undefined> {
  const result = await database.query<{ id: string; email: string }>(
    'SELECT id, email FROM users WHERE email = $1',
    [email],
  );
  return result.rows[0];
}

async function hashPassword(
  databaseUrl: string,
  databaseSsl: DatabaseSslMode,
  password: string,
): Promise<string> {
  const context = await getAuth(databaseUrl, databaseSsl).$context;
  return context.password.hash(password);
}

export async function createAdminAccount(
  databaseUrl: string,
  input: CreateAdminAccountInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<AdminAccount> {
  const email = normaliseEmail(input.email);
  assertCredentials(email, input.password);
  const password = await hashPassword(databaseUrl, databaseSsl, input.password);
  const id = randomUUID();
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('INSERT INTO users (id, name, email) VALUES ($1, $2, $3)', [
      id,
      email,
      email,
    ]);
    await client.query(
      `INSERT INTO accounts (id, account_id, provider_id, user_id, password)
       VALUES ($1, $2, 'credential', $2, $3)`,
      [randomUUID(), id, password],
    );
    await client.query('INSERT INTO admin_profiles (user_id) VALUES ($1)', [id]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return { id, email };
}

export async function setAdminPassword(
  databaseUrl: string,
  email: string,
  password: string,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<void> {
  const normalisedEmail = normaliseEmail(email);
  assertCredentials(normalisedEmail, password);
  const passwordHash = await hashPassword(databaseUrl, databaseSsl, password);
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const user = await findAdmin(pool, normalisedEmail);
  if (!user) {
    throw new Error('Admin account not found');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const updated = await client.query(
      `UPDATE accounts SET password = $2, updated_at = now()
       WHERE user_id = $1 AND provider_id = 'credential'`,
      [user.id, passwordHash],
    );
    if (updated.rowCount === 0) {
      await client.query(
        `INSERT INTO accounts (id, account_id, provider_id, user_id, password)
         VALUES ($1, $2, 'credential', $2, $3)`,
        [randomUUID(), user.id, passwordHash],
      );
    }
    await client.query('DELETE FROM sessions WHERE user_id = $1', [user.id]);
    await writeAuditEvent(client, {
      action: 'auth.password.changed',
      actorUserId: user.id,
      entity: 'admin',
      metadata: { email: user.email },
    });
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function setAdminDisabled(
  databaseUrl: string,
  email: string,
  disabled: boolean,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<void> {
  const normalisedEmail = normaliseEmail(email);
  assertCredentials(normalisedEmail);
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const user = await findAdmin(pool, normalisedEmail);
  if (!user) {
    throw new Error('Admin account not found');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const updated = await client.query(
      'UPDATE admin_profiles SET disabled = $2, updated_at = now() WHERE user_id = $1',
      [user.id, disabled],
    );
    if (updated.rowCount === 0) {
      await client.query('INSERT INTO admin_profiles (user_id, disabled) VALUES ($1, $2)', [
        user.id,
        disabled,
      ]);
    }
    if (disabled) {
      await client.query('DELETE FROM sessions WHERE user_id = $1', [user.id]);
    }
    await writeAuditEvent(client, {
      action: disabled ? 'auth.admin.disabled' : 'auth.admin.enabled',
      actorUserId: user.id,
      entity: 'admin',
      metadata: { email: user.email },
    });
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
