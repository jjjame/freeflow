import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { deleteAdminData, exportAdminData } from '../../src/lib/server/retention';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;
const pool = new Pool({ connectionString: TEST_DATABASE_URL });
const runId = randomUUID();
const suiteStartedAt = new Date();
const createdUserIds = new Set<string>();
const createdAuditEventIds = new Set<string>();
const createdThrottleKeys = new Set<string>();
const createdVerificationIds = new Set<string>();

interface SyntheticAdmin {
  id: string;
  email: string;
  name: string;
  image: string;
  passwordHash: string;
  accessToken: string;
  refreshToken: string;
  idToken: string;
  sessionToken: string;
  throttleKey: string;
  verificationId: string;
  verificationValue: string;
}

async function insertAuditEvent(
  actorUserId: string,
  action: string,
  metadata: Record<string, unknown>,
): Promise<string> {
  const result = await pool.query<{ id: string }>(
    `INSERT INTO audit_events (actor_user_id, action, entity, metadata, created_at)
     VALUES ($1, $2, 'synthetic-admin', $3, now())
     RETURNING id`,
    [actorUserId, action, JSON.stringify({ testRun: runId, ...metadata })],
  );
  createdAuditEventIds.add(result.rows[0].id);
  return result.rows[0].id;
}

async function insertSyntheticAdmin(label: string, disabled = false): Promise<SyntheticAdmin> {
  const id = randomUUID();
  const email = `${label}-${randomUUID()}@retention-request.invalid`;
  const name = `Synthetic ${label}`;
  const image = `https://images.retention-request.invalid/${label}.png`;
  const passwordHash = `password-hash-${randomUUID()}`;
  const accessToken = `access-token-${randomUUID()}`;
  const refreshToken = `refresh-token-${randomUUID()}`;
  const idToken = `id-token-${randomUUID()}`;
  const sessionToken = `session-token-${randomUUID()}`;
  const throttleKey = `${email}|203.0.113.70`;
  const verificationId = `verification-${randomUUID()}`;
  const verificationValue = `verification-value-${randomUUID()}`;

  await pool.query(
    `INSERT INTO users (id, name, email, email_verified, image, created_at, updated_at)
     VALUES ($1, $2, $3, true, $4, now(), now())`,
    [id, name, email, image],
  );
  await pool.query(
    'INSERT INTO admin_profiles (user_id, disabled, created_at, updated_at) VALUES ($1, $2, now(), now())',
    [id, disabled],
  );
  await pool.query(
    `INSERT INTO accounts
       (id, account_id, provider_id, user_id, access_token, refresh_token, id_token, password, created_at, updated_at)
     VALUES ($1, $2, 'credential', $3, $4, $5, $6, $7, now(), now())`,
    [`account-row-${randomUUID()}`, email, id, accessToken, refreshToken, idToken, passwordHash],
  );
  await pool.query(
    `INSERT INTO sessions
       (id, token, user_id, expires_at, created_at, updated_at, ip_address, user_agent)
     VALUES ($1, $2, $3, now() + interval '1 hour', now(), now(), $4, $5)`,
    [
      `session-row-${randomUUID()}`,
      sessionToken,
      id,
      '203.0.113.71',
      'retention-data-request-integration',
    ],
  );
  await pool.query(
    `INSERT INTO login_failures (throttle_key, failure_count, window_started_at, updated_at)
     VALUES ($1, 2, now(), now())`,
    [throttleKey],
  );
  await pool.query(
    `INSERT INTO verifications (id, identifier, value, expires_at, created_at, updated_at)
     VALUES ($1, $2, $3, now() + interval '1 hour', now(), now())`,
    [verificationId, email, verificationValue],
  );

  createdUserIds.add(id);
  createdThrottleKeys.add(throttleKey);
  createdVerificationIds.add(verificationId);

  return {
    id,
    email,
    name,
    image,
    passwordHash,
    accessToken,
    refreshToken,
    idToken,
    sessionToken,
    throttleKey,
    verificationId,
    verificationValue,
  };
}

async function countRows(sql: string, values: unknown[] = []): Promise<number> {
  const result = await pool.query<{ count: number }>(sql, values);
  return Number(result.rows[0]?.count);
}

async function adminState(userId: string) {
  const user = await pool.query(
    'SELECT name, email, email_verified, image, created_at, updated_at FROM users WHERE id = $1',
    [userId],
  );
  const profile = await pool.query(
    'SELECT disabled, created_at, updated_at FROM admin_profiles WHERE user_id = $1',
    [userId],
  );
  return {
    user: user.rows[0],
    profile: profile.rows[0],
    accounts: await countRows('SELECT count(*)::int AS count FROM accounts WHERE user_id = $1', [
      userId,
    ]),
    sessions: await countRows('SELECT count(*)::int AS count FROM sessions WHERE user_id = $1', [
      userId,
    ]),
  };
}

async function cleanup(): Promise<void> {
  await pool.query(
    `DELETE FROM audit_events
     WHERE metadata->>'testRun' = $1
        OR id = ANY($2::uuid[])
        OR (created_at >= $3 AND action IN ('retention.admin.export', 'retention.admin.deletion'))`,
    [runId, [...createdAuditEventIds], suiteStartedAt],
  );
  if (createdUserIds.size > 0) {
    const userIds = [...createdUserIds];
    await pool.query('DELETE FROM audit_events WHERE actor_user_id = ANY($1::text[])', [userIds]);
    await pool.query('DELETE FROM users WHERE id = ANY($1::text[])', [userIds]);
  }
  if (createdThrottleKeys.size > 0) {
    await pool.query('DELETE FROM login_failures WHERE throttle_key = ANY($1::text[])', [
      [...createdThrottleKeys],
    ]);
  }
  if (createdVerificationIds.size > 0) {
    await pool.query('DELETE FROM verifications WHERE id = ANY($1::text[])', [
      [...createdVerificationIds],
    ]);
  }
  createdUserIds.clear();
  createdAuditEventIds.clear();
  createdThrottleKeys.clear();
  createdVerificationIds.clear();
}

afterEach(cleanup);

describe('verified administrator export', () => {
  it('exports every server-held identifier without credentials and records the request', async () => {
    const target = await insertSyntheticAdmin('export-target');
    const actor = await insertSyntheticAdmin('export-actor');
    const firstAuditId = await insertAuditEvent(target.id, 'auth.sign_in.succeeded', {
      email: target.email,
      clientAddress: '203.0.113.72',
    });
    const secondAuditId = await insertAuditEvent(target.id, 'auth.password.changed', {
      email: target.email,
    });
    const requestReference = `REQ-EXPORT-${randomUUID()}`;
    const exportEventsBefore = await countRows(
      "SELECT count(*)::int AS count FROM audit_events WHERE action = 'retention.admin.export'",
    );

    const exported = await exportAdminData(TEST_DATABASE_URL, {
      email: target.email,
      requestReference,
      actorUserId: actor.id,
    });

    expect(exported.user).toMatchObject({
      id: target.id,
      name: target.name,
      email: target.email,
      emailVerified: true,
      image: target.image,
    });
    expect(typeof exported.user.createdAt).toBe('string');
    expect(typeof exported.user.updatedAt).toBe('string');
    expect(exported.adminProfile.disabled).toBe(false);
    expect(typeof exported.adminProfile.createdAt).toBe('string');
    expect(typeof exported.adminProfile.updatedAt).toBe('string');

    expect(exported.accounts).toHaveLength(1);
    expect(exported.accounts[0]).toMatchObject({
      providerId: 'credential',
      accountId: target.email,
    });
    expect(exported.accounts[0]).not.toHaveProperty('password');

    expect(exported.sessions).toHaveLength(1);
    expect(exported.sessions[0]).toMatchObject({
      ipAddress: '203.0.113.71',
      userAgent: 'retention-data-request-integration',
    });
    expect(exported.sessions[0]).not.toHaveProperty('token');

    expect(exported.auditEvents.map((event) => event.id).sort()).toEqual(
      [firstAuditId, secondAuditId].sort(),
    );
    expect(exported.loginFailures).toHaveLength(1);
    expect(exported.loginFailures[0]).toMatchObject({
      throttleKey: target.throttleKey,
      failureCount: 2,
    });
    expect(exported.verifications).toHaveLength(1);
    expect(exported.verifications[0].identifier).toBe(target.email);
    expect(exported.verifications[0]).not.toHaveProperty('value');

    const serialised = JSON.stringify(exported);
    for (const forbidden of [
      target.passwordHash,
      target.accessToken,
      target.refreshToken,
      target.idToken,
      target.sessionToken,
      target.verificationValue,
      TEST_DATABASE_URL,
      'postgres://',
      'BETTER_AUTH_SECRET',
    ]) {
      expect(serialised).not.toContain(forbidden);
    }

    expect(
      await countRows(
        "SELECT count(*)::int AS count FROM audit_events WHERE action = 'retention.admin.export'",
      ),
    ).toBe(exportEventsBefore + 1);
    const exportEvent = await pool.query<{ metadata: Record<string, unknown> }>(
      "SELECT metadata FROM audit_events WHERE action = 'retention.admin.export' ORDER BY created_at DESC LIMIT 1",
    );
    const metadata = exportEvent.rows[0].metadata;
    expect(metadata.targetUserId).toBe(target.id);
    expect(metadata.requestReference).toBe(requestReference);
    expect(metadata.counts).toEqual({
      accounts: 1,
      sessions: 1,
      auditEvents: 2,
      loginFailures: 1,
      verifications: 1,
    });
    const eventSerialised = JSON.stringify(metadata);
    expect(eventSerialised).not.toContain(target.email);
    expect(eventSerialised).not.toContain(target.passwordHash);
    expect(eventSerialised).not.toContain(target.sessionToken);
  });
});

describe('verified administrator deletion', () => {
  it('removes identifiers, revokes sessions and credentials and records the request', async () => {
    const target = await insertSyntheticAdmin('deletion-target');
    const actor = await insertSyntheticAdmin('deletion-actor');
    const targetAuditId = await insertAuditEvent(target.id, 'auth.sign_in.succeeded', {
      email: target.email,
      clientAddress: '203.0.113.73',
      keep: 'retained',
    });
    const actorStateBefore = await adminState(actor.id);
    const requestReference = `REQ-DELETE-${randomUUID()}`;
    const deletionEventsBefore = await countRows(
      "SELECT count(*)::int AS count FROM audit_events WHERE action = 'retention.admin.deletion'",
    );

    const result = await deleteAdminData(TEST_DATABASE_URL, {
      email: target.email,
      requestReference,
      actorUserId: actor.id,
    });

    expect(result.targetUserId).toBe(target.id);
    expect(result.anonymisedAdmins).toBe(1);
    expect(result.deletedAccounts).toBe(1);
    expect(result.deletedSessions).toBe(1);
    expect(result.deletedLoginFailures).toBe(1);
    expect(result.deletedVerifications).toBe(1);

    const user = await pool.query<{
      name: string;
      email: string;
      email_verified: boolean;
      image: string | null;
    }>('SELECT name, email, email_verified, image FROM users WHERE id = $1', [target.id]);
    const profile = await pool.query<{ disabled: boolean }>(
      'SELECT disabled FROM admin_profiles WHERE user_id = $1',
      [target.id],
    );
    expect(user.rows[0].email).not.toBe(target.email);
    expect(user.rows[0].email).toMatch(/@anonymised\.invalid$/);
    expect(user.rows[0].name).not.toBe(target.name);
    expect(user.rows[0].name.length).toBeGreaterThan(0);
    expect(user.rows[0].image).toBeNull();
    expect(user.rows[0].email_verified).toBe(false);
    expect(profile.rows[0].disabled).toBe(true);
    expect(
      await countRows('SELECT count(*)::int AS count FROM accounts WHERE user_id = $1', [
        target.id,
      ]),
    ).toBe(0);
    expect(
      await countRows('SELECT count(*)::int AS count FROM sessions WHERE user_id = $1', [
        target.id,
      ]),
    ).toBe(0);
    expect(
      await countRows('SELECT count(*)::int AS count FROM login_failures WHERE throttle_key = $1', [
        target.throttleKey,
      ]),
    ).toBe(0);
    expect(
      await countRows('SELECT count(*)::int AS count FROM verifications WHERE id = $1', [
        target.verificationId,
      ]),
    ).toBe(0);
    expect(await adminState(actor.id)).toEqual(actorStateBefore);

    const scrubbedAudit = await pool.query<{ metadata: Record<string, unknown> }>(
      'SELECT metadata FROM audit_events WHERE id = $1',
      [targetAuditId],
    );
    expect(scrubbedAudit.rows[0].metadata).not.toHaveProperty('email');
    expect(scrubbedAudit.rows[0].metadata).not.toHaveProperty('clientAddress');
    expect(scrubbedAudit.rows[0].metadata.keep).toBe('retained');

    expect(
      await countRows(
        "SELECT count(*)::int AS count FROM audit_events WHERE action = 'retention.admin.deletion'",
      ),
    ).toBe(deletionEventsBefore + 1);
    const deletionEvent = await pool.query<{ metadata: Record<string, unknown> }>(
      "SELECT metadata FROM audit_events WHERE action = 'retention.admin.deletion' ORDER BY created_at DESC LIMIT 1",
    );
    const metadata = deletionEvent.rows[0].metadata;
    expect(metadata.targetUserId).toBe(target.id);
    expect(metadata.requestReference).toBe(requestReference);
    expect(metadata.counts).toEqual({
      accounts: 1,
      sessions: 1,
      loginFailures: 1,
      verifications: 1,
    });
    const eventSerialised = JSON.stringify(metadata);
    expect(eventSerialised).not.toContain(target.email);
    expect(eventSerialised).not.toContain(target.passwordHash);
    expect(eventSerialised).not.toContain(target.sessionToken);
    expect(eventSerialised).not.toContain(TEST_DATABASE_URL);
    expect(eventSerialised).not.toContain('BETTER_AUTH_SECRET');
  });

  it('fails visibly for an unknown target without changing data or recording a request', async () => {
    const target = await insertSyntheticAdmin('deletion-unknown-sentinel');
    const actor = await insertSyntheticAdmin('deletion-unknown-actor');
    const targetStateBefore = await adminState(target.id);
    const deletionEventsBefore = await countRows(
      "SELECT count(*)::int AS count FROM audit_events WHERE action = 'retention.admin.deletion'",
    );

    await expect(
      deleteAdminData(TEST_DATABASE_URL, {
        email: `missing-${randomUUID()}@retention-request.invalid`,
        requestReference: `REQ-MISSING-${randomUUID()}`,
        actorUserId: actor.id,
      }),
    ).rejects.toThrow(/not found|unknown|no admin/i);

    expect(await adminState(target.id)).toEqual(targetStateBefore);
    expect(
      await countRows(
        "SELECT count(*)::int AS count FROM audit_events WHERE action = 'retention.admin.deletion'",
      ),
    ).toBe(deletionEventsBefore);
  });
});
