import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { signInAdmin, signOutAdmin } from '../../src/lib/server/auth';
import {
  previewRetention,
  runRetentionPurge,
  verifyRetentionBoundaries,
} from '../../src/lib/server/retention';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;
const pool = new Pool({ connectionString: TEST_DATABASE_URL });
const runId = randomUUID();
const suiteStartedAt = new Date();
const createdUserIds = new Set<string>();
const createdAuditEventIds = new Set<string>();
const createdThrottleKeys = new Set<string>();
const createdVerificationIds = new Set<string>();

const fixedNow = new Date('2026-12-06T12:00:00.000Z');
const fixedCutoff = new Date('2026-09-07T12:00:00.000Z');
const oneSecondBeforeCutoff = new Date(fixedCutoff.getTime() - 1000);
const oneSecondAfterCutoff = new Date(fixedCutoff.getTime() + 1000);

const catalogTables = [
  'routines',
  'tags',
  'channels',
  'routine_tags',
  'channel_default_tags',
  'import_runs',
  'import_issues',
] as const;

interface SyntheticAdminOptions {
  label: string;
  disabled: boolean;
  profileUpdatedAt: Date;
  withAccount?: boolean;
  withSession?: boolean;
  withLoginFailure?: boolean;
  withVerification?: boolean;
}

interface SyntheticAdmin {
  id: string;
  email: string;
  name: string;
  image: string;
  accountId: string;
  sessionToken: string;
  throttleKey: string;
  verificationId: string;
}

async function insertAuditEvent(
  createdAt: Date,
  action: string,
  options: { actorUserId?: string | null; metadata?: Record<string, unknown> } = {},
): Promise<string> {
  const result = await pool.query<{ id: string }>(
    `INSERT INTO audit_events (actor_user_id, action, entity, metadata, created_at)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id`,
    [
      options.actorUserId ?? null,
      action,
      'synthetic-retention',
      JSON.stringify({ testRun: runId, ...(options.metadata ?? {}) }),
      createdAt,
    ],
  );
  const id = result.rows[0].id;
  createdAuditEventIds.add(id);
  return id;
}

async function insertAdmin(options: SyntheticAdminOptions): Promise<SyntheticAdmin> {
  const id = randomUUID();
  const email = `${options.label}-${randomUUID()}@retention-test.invalid`;
  const name = `Synthetic ${options.label}`;
  const image = `https://images.retention-test.invalid/${options.label}.png`;
  const accountId = `account-${randomUUID()}`;
  const sessionToken = `session-token-${randomUUID()}`;
  const throttleKey = `${email}|203.0.113.50`;
  const verificationId = `verification-${randomUUID()}`;

  await pool.query(
    `INSERT INTO users (id, name, email, email_verified, image, created_at, updated_at)
     VALUES ($1, $2, $3, true, $4, $5, $5)`,
    [id, name, email, image, options.profileUpdatedAt],
  );
  await pool.query(
    `INSERT INTO admin_profiles (user_id, disabled, created_at, updated_at)
     VALUES ($1, $2, $3, $3)`,
    [id, options.disabled, options.profileUpdatedAt],
  );
  createdUserIds.add(id);

  if (options.withAccount !== false) {
    await pool.query(
      `INSERT INTO accounts
         (id, account_id, provider_id, user_id, access_token, refresh_token, id_token, password, created_at, updated_at)
       VALUES ($1, $2, 'credential', $3, $4, $5, $6, $7, $8, $8)`,
      [
        `account-row-${randomUUID()}`,
        accountId,
        id,
        `access-token-${randomUUID()}`,
        `refresh-token-${randomUUID()}`,
        `id-token-${randomUUID()}`,
        `password-hash-${randomUUID()}`,
        options.profileUpdatedAt,
      ],
    );
  }

  if (options.withSession !== false) {
    await pool.query(
      `INSERT INTO sessions
         (id, token, user_id, expires_at, created_at, updated_at, ip_address, user_agent)
       VALUES ($1, $2, $3, $4, $5, $5, $6, $7)`,
      [
        `session-row-${randomUUID()}`,
        sessionToken,
        id,
        new Date(fixedNow.getTime() + 60 * 60 * 1000),
        options.profileUpdatedAt,
        '203.0.113.51',
        'retention-integration',
      ],
    );
  }

  if (options.withLoginFailure !== false) {
    await pool.query(
      `INSERT INTO login_failures (throttle_key, failure_count, window_started_at, updated_at)
       VALUES ($1, 3, $2, $2)`,
      [throttleKey, options.profileUpdatedAt],
    );
    createdThrottleKeys.add(throttleKey);
  }

  if (options.withVerification !== false) {
    await pool.query(
      `INSERT INTO verifications (id, identifier, value, expires_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $5)`,
      [
        verificationId,
        email,
        `verification-value-${randomUUID()}`,
        new Date(fixedNow.getTime() + 60 * 60 * 1000),
        options.profileUpdatedAt,
      ],
    );
    createdVerificationIds.add(verificationId);
  }

  return { id, email, name, image, accountId, sessionToken, throttleKey, verificationId };
}

async function countRows(sql: string, values: unknown[] = []): Promise<number> {
  const result = await pool.query<{ count: number }>(sql, values);
  return Number(result.rows[0]?.count);
}

async function catalogCounts(): Promise<Record<string, number>> {
  const entries = await Promise.all(
    catalogTables.map(async (table): Promise<[string, number]> => [
      table,
      await countRows(`SELECT count(*)::int AS count FROM ${table}`),
    ]),
  );
  return Object.fromEntries(entries);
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
        OR (created_at >= $3 AND action IN ('retention.purge', 'retention.verification'))`,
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

describe('retention preview', () => {
  it('counts audit events and administrators on each side of the exact cutoff', async () => {
    await insertAuditEvent(oneSecondBeforeCutoff, 'retention-test.preview.older');
    await insertAuditEvent(fixedCutoff, 'retention-test.preview.boundary');
    await insertAuditEvent(oneSecondAfterCutoff, 'retention-test.preview.newer');
    await insertAdmin({
      label: 'preview-disabled-past',
      disabled: true,
      profileUpdatedAt: oneSecondBeforeCutoff,
    });
    await insertAdmin({
      label: 'preview-disabled-boundary',
      disabled: true,
      profileUpdatedAt: fixedCutoff,
    });
    await insertAdmin({
      label: 'preview-disabled-within',
      disabled: true,
      profileUpdatedAt: oneSecondAfterCutoff,
    });
    await insertAdmin({
      label: 'preview-active',
      disabled: false,
      profileUpdatedAt: oneSecondBeforeCutoff,
    });

    const expectedAudit = await pool.query<{
      older_than_cutoff: number;
      at_cutoff: number;
      newer_than_cutoff: number;
    }>(
      `SELECT
         count(*) FILTER (WHERE created_at < $1)::int AS older_than_cutoff,
         count(*) FILTER (WHERE created_at = $1)::int AS at_cutoff,
         count(*) FILTER (WHERE created_at > $1)::int AS newer_than_cutoff
       FROM audit_events`,
      [fixedCutoff],
    );
    const expectedAdmins = await pool.query<{
      past: number;
      within: number;
      active: number;
    }>(
      `SELECT
         count(*) FILTER (WHERE disabled AND updated_at < $1)::int AS past,
         count(*) FILTER (WHERE disabled AND updated_at >= $1)::int AS within,
         count(*) FILTER (WHERE NOT disabled)::int AS active
       FROM admin_profiles`,
      [fixedCutoff],
    );

    const preview = await previewRetention(TEST_DATABASE_URL, fixedNow);

    expect(preview).toEqual({
      olderThanCutoff: Number(expectedAudit.rows[0].older_than_cutoff),
      atCutoff: Number(expectedAudit.rows[0].at_cutoff),
      newerThanCutoff: Number(expectedAudit.rows[0].newer_than_cutoff),
      disabledAdminsPastWindow: Number(expectedAdmins.rows[0].past),
      disabledAdminsWithinWindow: Number(expectedAdmins.rows[0].within),
      activeAdmins: Number(expectedAdmins.rows[0].active),
    });
  });
});

describe('retention purge', () => {
  it('deletes only audit events strictly older than the cutoff and leaves the catalog unchanged', async () => {
    const olderEventId = await insertAuditEvent(
      oneSecondBeforeCutoff,
      'retention-test.purge.older',
    );
    const boundaryEventId = await insertAuditEvent(fixedCutoff, 'retention-test.purge.boundary');
    const newerEventId = await insertAuditEvent(
      oneSecondAfterCutoff,
      'retention-test.purge.newer',
    );
    const catalogBefore = await catalogCounts();
    const expectedAudit = await pool.query<{
      older_than_cutoff: number;
      at_cutoff: number;
      newer_than_cutoff: number;
    }>(
      `SELECT
         count(*) FILTER (WHERE created_at < $1)::int AS older_than_cutoff,
         count(*) FILTER (WHERE created_at = $1)::int AS at_cutoff,
         count(*) FILTER (WHERE created_at > $1)::int AS newer_than_cutoff
       FROM audit_events`,
      [fixedCutoff],
    );
    const expectedAnonymised = await countRows(
      'SELECT count(*)::int AS count FROM admin_profiles WHERE disabled = true AND updated_at < $1',
      [fixedCutoff],
    );
    const expectedActive = await countRows(
      'SELECT count(*)::int AS count FROM admin_profiles WHERE disabled = false',
    );
    const purgeEventsBefore = await countRows(
      "SELECT count(*)::int AS count FROM audit_events WHERE action = 'retention.purge' AND created_at >= $1",
      [suiteStartedAt],
    );

    const result = await runRetentionPurge(TEST_DATABASE_URL, {
      now: fixedNow,
      actorUserId: null,
      trigger: 'scheduled',
    });

    expect(result.deleted).toBe(Number(expectedAudit.rows[0].older_than_cutoff));
    expect(result.boundaryRetained).toBe(Number(expectedAudit.rows[0].at_cutoff));
    expect(result.newer).toBe(Number(expectedAudit.rows[0].newer_than_cutoff));
    expect(result.anonymisedAdmins).toBe(expectedAnonymised);
    expect(result.activeAdmins).toBe(expectedActive);
    expect(result.cutoff).toEqual(fixedCutoff);
    expect(await catalogCounts()).toEqual(catalogBefore);

    const remainingAuditIds = (
      await pool.query<{ id: string }>('SELECT id FROM audit_events WHERE id = ANY($1::uuid[])', [
        [olderEventId, boundaryEventId, newerEventId],
      ])
    ).rows.map((row) => row.id);
    expect(remainingAuditIds).not.toContain(olderEventId);
    expect(remainingAuditIds).toContain(boundaryEventId);
    expect(remainingAuditIds).toContain(newerEventId);

    expect(
      await countRows(
        "SELECT count(*)::int AS count FROM audit_events WHERE action = 'retention.purge' AND created_at >= $1",
        [suiteStartedAt],
      ),
    ).toBe(purgeEventsBefore + 1);
  });

  it('anonymises only disabled administrators older than the window and preserves access denial', async () => {
    const oldAdmin = await insertAdmin({
      label: 'purge-old-disabled',
      disabled: true,
      profileUpdatedAt: oneSecondBeforeCutoff,
    });
    const boundaryAdmin = await insertAdmin({
      label: 'purge-boundary-disabled',
      disabled: true,
      profileUpdatedAt: fixedCutoff,
    });
    const withinAdmin = await insertAdmin({
      label: 'purge-within-disabled',
      disabled: true,
      profileUpdatedAt: oneSecondAfterCutoff,
    });
    const activeAdmin = await insertAdmin({
      label: 'purge-active',
      disabled: false,
      profileUpdatedAt: oneSecondBeforeCutoff,
    });
    const oldAdminAuditId = await insertAuditEvent(
      oneSecondAfterCutoff,
      'retention-test.purge.old-admin-audit',
      {
        actorUserId: oldAdmin.id,
        metadata: { email: oldAdmin.email, clientAddress: '203.0.113.52', keep: 'retained' },
      },
    );
    const boundaryStateBefore = await adminState(boundaryAdmin.id);
    const withinStateBefore = await adminState(withinAdmin.id);
    const activeStateBefore = await adminState(activeAdmin.id);
    const purgeEventsBefore = await countRows(
      "SELECT count(*)::int AS count FROM audit_events WHERE action = 'retention.purge' AND created_at >= $1",
      [suiteStartedAt],
    );

    await runRetentionPurge(TEST_DATABASE_URL, {
      now: fixedNow,
      actorUserId: null,
      trigger: 'admin',
      requestReference: 'SYNTHETIC-RETENTION-RUN',
    });

    const oldUser = await pool.query<{
      name: string;
      email: string;
      email_verified: boolean;
      image: string | null;
    }>('SELECT name, email, email_verified, image FROM users WHERE id = $1', [oldAdmin.id]);
    const oldProfile = await pool.query<{ disabled: boolean }>(
      'SELECT disabled FROM admin_profiles WHERE user_id = $1',
      [oldAdmin.id],
    );

    expect(oldUser.rows[0].email).not.toBe(oldAdmin.email);
    expect(oldUser.rows[0].email).toMatch(/@anonymised\.invalid$/);
    expect(oldUser.rows[0].name).not.toBe(oldAdmin.name);
    expect(oldUser.rows[0].name.length).toBeGreaterThan(0);
    expect(oldUser.rows[0].image).toBeNull();
    expect(oldUser.rows[0].email_verified).toBe(false);
    expect(oldProfile.rows[0].disabled).toBe(true);
    expect(
      await countRows('SELECT count(*)::int AS count FROM accounts WHERE user_id = $1', [
        oldAdmin.id,
      ]),
    ).toBe(0);
    expect(
      await countRows('SELECT count(*)::int AS count FROM sessions WHERE user_id = $1', [
        oldAdmin.id,
      ]),
    ).toBe(0);
    expect(
      await countRows('SELECT count(*)::int AS count FROM login_failures WHERE throttle_key = $1', [
        oldAdmin.throttleKey,
      ]),
    ).toBe(0);
    expect(
      await countRows('SELECT count(*)::int AS count FROM verifications WHERE id = $1', [
        oldAdmin.verificationId,
      ]),
    ).toBe(0);

    const scrubbedAudit = await pool.query<{ metadata: Record<string, unknown> }>(
      'SELECT metadata FROM audit_events WHERE id = $1',
      [oldAdminAuditId],
    );
    expect(scrubbedAudit.rows[0].metadata).not.toHaveProperty('email');
    expect(scrubbedAudit.rows[0].metadata).not.toHaveProperty('clientAddress');
    expect(scrubbedAudit.rows[0].metadata.keep).toBe('retained');

    expect(await adminState(boundaryAdmin.id)).toEqual(boundaryStateBefore);
    expect(await adminState(withinAdmin.id)).toEqual(withinStateBefore);
    expect(await adminState(activeAdmin.id)).toEqual(activeStateBefore);

    const purgeEvents = await pool.query<{
      metadata: Record<string, unknown>;
    }>(
      "SELECT metadata FROM audit_events WHERE action = 'retention.purge' AND created_at >= $1 ORDER BY created_at ASC",
      [suiteStartedAt],
    );
    expect(purgeEvents.rows).toHaveLength(purgeEventsBefore + 1);
    const metadata = purgeEvents.rows[purgeEvents.rows.length - 1].metadata;
    expect(metadata.cutoff).toBe(fixedCutoff.toISOString());
    expect(metadata.trigger).toBe('admin');
    expect(Number(metadata.deleted)).toBeGreaterThanOrEqual(0);
    expect(Number(metadata.boundaryRetained)).toBeGreaterThanOrEqual(0);
    expect(Number(metadata.newer)).toBeGreaterThanOrEqual(0);
    expect(Number(metadata.anonymisedAdmins)).toBeGreaterThanOrEqual(1);
    expect(Number(metadata.activeAdmins)).toBeGreaterThanOrEqual(1);
    const serialised = JSON.stringify(metadata);
    for (const forbidden of [
      oldAdmin.email,
      boundaryAdmin.email,
      withinAdmin.email,
      activeAdmin.email,
      oldAdmin.sessionToken,
      TEST_DATABASE_URL,
      'postgres://',
      'BETTER_AUTH_SECRET',
    ]) {
      expect(serialised).not.toContain(forbidden);
    }
  });
});

describe('synthetic boundary verification', () => {
  it('proves every boundary outcome, rolls back synthetic rows and records a passing audit event', async () => {
    const usersBefore = await countRows('SELECT count(*)::int AS count FROM users');
    const auditBefore = await countRows('SELECT count(*)::int AS count FROM audit_events');
    const catalogBefore = await catalogCounts();
    const verificationEventsBefore = await countRows(
      "SELECT count(*)::int AS count FROM audit_events WHERE action = 'retention.verification'",
    );
    const actor = await pool.query<{ id: string }>(
      "SELECT id FROM users WHERE email = 'admin@freeflow.test'",
    );

    const result = await verifyRetentionBoundaries(TEST_DATABASE_URL, actor.rows[0].id);

    expect(result).toEqual({
      status: 'pass',
      boundaryRetained: true,
      olderDeleted: true,
      newerUnchanged: true,
      catalogUnchanged: true,
      activeAdminIntact: true,
      disabledAdminAnonymised: true,
    });
    expect(await countRows('SELECT count(*)::int AS count FROM users')).toBe(usersBefore);
    expect(await catalogCounts()).toEqual(catalogBefore);
    expect(await countRows('SELECT count(*)::int AS count FROM audit_events')).toBe(
      auditBefore + 1,
    );
    expect(
      await countRows(
        "SELECT count(*)::int AS count FROM audit_events WHERE action = 'retention.verification'",
      ),
    ).toBe(verificationEventsBefore + 1);
    const verificationEvent = await pool.query<{ metadata: Record<string, unknown> }>(
      "SELECT metadata FROM audit_events WHERE action = 'retention.verification' ORDER BY created_at DESC LIMIT 1",
    );
    const serialised = JSON.stringify(verificationEvent.rows[0].metadata);
    expect(serialised).not.toContain(TEST_DATABASE_URL);
    expect(serialised).not.toContain('postgres://');
    expect(serialised).not.toContain('BETTER_AUTH_SECRET');
    expect(serialised).not.toContain('password');
    expect(serialised).not.toContain('session-token');
  });
});

describe('seeded data-request administrator', () => {
  it('creates the active synthetic administrator and leaves the existing seeded admins unchanged', async () => {
    const seeded = await pool.query<{ email: string; disabled: boolean }>(
      `SELECT u.email, p.disabled
       FROM users u
       JOIN admin_profiles p ON p.user_id = u.id
       WHERE u.email = ANY($1::text[])`,
      [['admin@freeflow.test', 'disabled@freeflow.test', 'request-admin@freeflow.test']],
    );
    const byEmail = new Map(seeded.rows.map((row) => [row.email, row.disabled]));

    expect(byEmail.get('request-admin@freeflow.test')).toBe(false);
    expect(byEmail.get('admin@freeflow.test')).toBe(false);
    expect(byEmail.get('disabled@freeflow.test')).toBe(true);

    const signedIn = await signInAdmin(
      TEST_DATABASE_URL,
      { email: 'request-admin@freeflow.test', password: 'freeflow-test-admin-password' },
      { clientAddress: '203.0.113.60', userAgent: 'retention-seed-integration' },
    );

    expect(signedIn.status).toBe('authenticated');
    if (signedIn.status === 'authenticated') {
      await signOutAdmin(TEST_DATABASE_URL, signedIn.token);
    }
  });
});
