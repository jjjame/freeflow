import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { writeAuditEvent } from './audit';
import type { DatabaseSslMode } from './config';
import { getSharedPool } from './db/pool';

export const AUDIT_RETENTION_DAYS = 90;

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;
const ANONYMISED_EMAIL_DOMAIN = 'anonymised.invalid';
const ANONYMISED_NAME = 'Deleted administrator';
const RETENTION_ACTIONS = [
  'retention.purge',
  'retention.verification',
  'retention.admin.export',
  'retention.admin.deletion',
] as const;
const catalogTables = [
  'routines',
  'tags',
  'channels',
  'routine_tags',
  'channel_default_tags',
  'import_runs',
  'import_issues',
] as const;

export type RetentionTrigger = 'admin' | 'scheduled';

export interface RetentionPurgeOptions {
  now: Date;
  actorUserId: string | null;
  trigger: RetentionTrigger;
  requestReference?: string;
}

export interface RetentionPurgeResult {
  cutoff: Date;
  deleted: number;
  boundaryRetained: number;
  newer: number;
  anonymisedAdmins: number;
  activeAdmins: number;
}

export interface RetentionPreview {
  olderThanCutoff: number;
  atCutoff: number;
  newerThanCutoff: number;
  disabledAdminsPastWindow: number;
  disabledAdminsWithinWindow: number;
  activeAdmins: number;
}

export interface RetentionBoundaryVerification {
  status: 'pass' | 'fail';
  boundaryRetained: boolean;
  olderDeleted: boolean;
  newerUnchanged: boolean;
  catalogUnchanged: boolean;
  activeAdminIntact: boolean;
  disabledAdminAnonymised: boolean;
}

export interface AdminDataRequestOptions {
  email: string;
  requestReference: string;
  actorUserId: string;
}

export interface ExportedAdminUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExportedAdminProfile {
  disabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ExportedAdminAccount {
  id: string;
  providerId: string;
  accountId: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExportedAdminSession {
  id: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  ipAddress: string | null;
  userAgent: string | null;
}

export interface ExportedAdminAuditEvent {
  id: string;
  action: string;
  entity: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ExportedAdminLoginFailure {
  throttleKey: string;
  failureCount: number;
  windowStartedAt: string;
  updatedAt: string;
}

export interface ExportedAdminVerification {
  id: string;
  identifier: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminDataExport {
  user: ExportedAdminUser;
  adminProfile: ExportedAdminProfile;
  accounts: ExportedAdminAccount[];
  sessions: ExportedAdminSession[];
  auditEvents: ExportedAdminAuditEvent[];
  loginFailures: ExportedAdminLoginFailure[];
  verifications: ExportedAdminVerification[];
}

export interface AdminDataDeletionResult {
  targetUserId: string;
  anonymisedAdmins: number;
  deletedAccounts: number;
  deletedSessions: number;
  deletedLoginFailures: number;
  deletedVerifications: number;
}

export interface RecentRetentionAuditEntry {
  id: string;
  action: string;
  createdAt: string;
}

interface AdminTargetRow {
  id: string;
  email: string;
}

interface CountRow {
  count: number;
}

interface DeletionCounts {
  accounts: number;
  sessions: number;
  loginFailures: number;
  verifications: number;
}

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

async function count(client: PoolClient, sql: string, values: unknown[] = []): Promise<number> {
  const result = await client.query<CountRow>(sql, values);
  return Number(result.rows[0]?.count ?? 0);
}

async function auditEventExists(client: PoolClient, id: string): Promise<boolean> {
  const result = await client.query('SELECT 1 FROM audit_events WHERE id = $1', [id]);
  return result.rowCount === 1;
}

async function findAdminTarget(client: PoolClient, email: string): Promise<AdminTargetRow> {
  const result = await client.query<AdminTargetRow>(
    'SELECT id, email FROM users WHERE email = $1',
    [email],
  );
  const row = result.rows[0];
  if (!row) {
    throw new Error('Admin account not found');
  }
  return row;
}

async function anonymiseAdmin(
  client: PoolClient,
  userId: string,
  previousEmail: string,
): Promise<DeletionCounts> {
  await client.query(
    `UPDATE users
     SET name = $2, email = $3, email_verified = false, image = NULL, updated_at = now()
     WHERE id = $1`,
    [userId, ANONYMISED_NAME, `deleted-${randomUUID()}@${ANONYMISED_EMAIL_DOMAIN}`],
  );
  await client.query(
    'UPDATE admin_profiles SET disabled = true, updated_at = now() WHERE user_id = $1',
    [userId],
  );
  const accounts = await client.query('DELETE FROM accounts WHERE user_id = $1', [userId]);
  const sessions = await client.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
  const loginFailures = await client.query(
    `DELETE FROM login_failures WHERE split_part(throttle_key, '|', 1) = $1`,
    [previousEmail],
  );
  const verifications = await client.query('DELETE FROM verifications WHERE identifier = $1', [
    previousEmail,
  ]);
  await client.query(
    `UPDATE audit_events
     SET metadata = metadata - 'email' - 'clientAddress'
     WHERE actor_user_id = $1 OR metadata->>'email' = $2`,
    [userId, previousEmail],
  );
  return {
    accounts: accounts.rowCount ?? 0,
    sessions: sessions.rowCount ?? 0,
    loginFailures: loginFailures.rowCount ?? 0,
    verifications: verifications.rowCount ?? 0,
  };
}

async function catalogCounts(client: PoolClient): Promise<Record<string, number>> {
  const entries: [string, number][] = [];
  for (const table of catalogTables) {
    entries.push([table, await count(client, `SELECT count(*)::int AS count FROM ${table}`)]);
  }
  return Object.fromEntries(entries);
}

async function possibleAdminTargets(client: PoolClient, cutoff: Date): Promise<AdminTargetRow[]> {
  const result = await client.query<AdminTargetRow>(
    `SELECT u.id, u.email
     FROM admin_profiles p
     JOIN users u ON u.id = p.user_id
     WHERE p.disabled = true AND p.updated_at < $1`,
    [cutoff],
  );
  return result.rows;
}

async function purgeAuditEvents(client: PoolClient, cutoff: Date): Promise<number> {
  const result = await client.query('DELETE FROM audit_events WHERE created_at < $1', [cutoff]);
  return result.rowCount ?? 0;
}

async function runPurgeInTransaction(
  client: PoolClient,
  options: RetentionPurgeOptions,
): Promise<RetentionPurgeResult> {
  const cutoff = retentionCutoff(options.now);
  const boundaryRetained = await count(
    client,
    'SELECT count(*)::int AS count FROM audit_events WHERE created_at = $1',
    [cutoff],
  );
  const newer = await count(
    client,
    'SELECT count(*)::int AS count FROM audit_events WHERE created_at > $1',
    [cutoff],
  );
  const activeAdmins = await count(
    client,
    'SELECT count(*)::int AS count FROM admin_profiles WHERE disabled = false',
  );
  const targets = await possibleAdminTargets(client, cutoff);
  for (const target of targets) {
    await anonymiseAdmin(client, target.id, target.email);
  }
  const deleted = await purgeAuditEvents(client, cutoff);
  const metadata: Record<string, unknown> = {
    cutoff: cutoff.toISOString(),
    trigger: options.trigger,
    deleted,
    boundaryRetained,
    newer,
    anonymisedAdmins: targets.length,
    activeAdmins,
  };
  if (options.requestReference) {
    metadata.requestReference = options.requestReference;
  }
  await writeAuditEvent(client, {
    action: 'retention.purge',
    actorUserId: options.actorUserId,
    entity: 'retention',
    metadata,
  });
  return {
    cutoff,
    deleted,
    boundaryRetained,
    newer,
    anonymisedAdmins: targets.length,
    activeAdmins,
  };
}

export function retentionCutoff(now: Date): Date {
  return new Date(now.getTime() - AUDIT_RETENTION_DAYS * MILLISECONDS_PER_DAY);
}

export async function runRetentionPurge(
  databaseUrl: string,
  options: RetentionPurgeOptions,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<RetentionPurgeResult> {
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await runPurgeInTransaction(client, options);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function previewRetention(
  databaseUrl: string,
  now: Date,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<RetentionPreview> {
  const cutoff = retentionCutoff(now);
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const client = await pool.connect();
  try {
    const audit = await client.query<{
      older_than_cutoff: number;
      at_cutoff: number;
      newer_than_cutoff: number;
    }>(
      `SELECT
         count(*) FILTER (WHERE created_at < $1)::int AS older_than_cutoff,
         count(*) FILTER (WHERE created_at = $1)::int AS at_cutoff,
         count(*) FILTER (WHERE created_at > $1)::int AS newer_than_cutoff
       FROM audit_events`,
      [cutoff],
    );
    const admins = await client.query<{
      past: number;
      within: number;
      active: number;
    }>(
      `SELECT
         count(*) FILTER (WHERE disabled AND updated_at < $1)::int AS past,
         count(*) FILTER (WHERE disabled AND updated_at >= $1)::int AS within,
         count(*) FILTER (WHERE NOT disabled)::int AS active
       FROM admin_profiles`,
      [cutoff],
    );
    return {
      olderThanCutoff: Number(audit.rows[0]?.older_than_cutoff ?? 0),
      atCutoff: Number(audit.rows[0]?.at_cutoff ?? 0),
      newerThanCutoff: Number(audit.rows[0]?.newer_than_cutoff ?? 0),
      disabledAdminsPastWindow: Number(admins.rows[0]?.past ?? 0),
      disabledAdminsWithinWindow: Number(admins.rows[0]?.within ?? 0),
      activeAdmins: Number(admins.rows[0]?.active ?? 0),
    };
  } finally {
    client.release();
  }
}

export async function verifyRetentionBoundaries(
  databaseUrl: string,
  actorUserId: string,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<RetentionBoundaryVerification> {
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const client = await pool.connect();
  const now = new Date();
  const cutoff = retentionCutoff(now);
  const oneSecondBefore = new Date(cutoff.getTime() - 1000);
  const oneSecondAfter = new Date(cutoff.getTime() + 1000);
  const marker = randomUUID();
  const boundaryEventId = randomUUID();
  const olderEventId = randomUUID();
  const newerEventId = randomUUID();
  const disabledUserId = randomUUID();
  const activeUserId = randomUUID();
  const disabledEmail = `verification-disabled-${marker}@verification.invalid`;
  const activeEmail = `verification-active-${marker}@verification.invalid`;
  let verification: RetentionBoundaryVerification;
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    const catalogBefore = await catalogCounts(client);
    await client.query(
      `INSERT INTO audit_events (id, actor_user_id, action, entity, metadata, created_at)
       VALUES
         ($1, NULL, 'retention.verification.boundary', 'retention-verification', $2, $3),
         ($4, NULL, 'retention.verification.older', 'retention-verification', $2, $5),
         ($6, NULL, 'retention.verification.newer', 'retention-verification', $2, $7)`,
      [
        boundaryEventId,
        JSON.stringify({ marker }),
        cutoff,
        olderEventId,
        oneSecondBefore,
        newerEventId,
        oneSecondAfter,
      ],
    );
    await client.query(
      `INSERT INTO users (id, name, email, email_verified, image, created_at, updated_at)
       VALUES
         ($1, 'Verification disabled administrator', $2, true, NULL, $3, $3),
         ($4, 'Verification active administrator', $5, true, NULL, $3, $3)`,
      [disabledUserId, disabledEmail, oneSecondBefore, activeUserId, activeEmail],
    );
    await client.query(
      `INSERT INTO admin_profiles (user_id, disabled, created_at, updated_at)
       VALUES ($1, true, $2, $2), ($3, false, $2, $2)`,
      [disabledUserId, oneSecondBefore, activeUserId],
    );
    await client.query(
      `INSERT INTO accounts (id, account_id, provider_id, user_id, password, created_at, updated_at)
       VALUES ($1, $2, 'credential', $3, $4, $5, $5)`,
      [
        `verification-account-${marker}`,
        disabledEmail,
        disabledUserId,
        `verification-credential-${marker}`,
        oneSecondBefore,
      ],
    );
    await client.query(
      `INSERT INTO sessions (id, token, user_id, expires_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $5)`,
      [
        `verification-session-${marker}`,
        `verification-token-${marker}`,
        disabledUserId,
        oneSecondAfter,
        oneSecondBefore,
      ],
    );

    await runPurgeInTransaction(client, {
      now,
      actorUserId: null,
      trigger: 'admin',
      requestReference: 'BOUNDARY-VERIFICATION',
    });

    const boundaryRetained = await auditEventExists(client, boundaryEventId);
    const olderDeleted = !(await auditEventExists(client, olderEventId));
    const newerUnchanged = await auditEventExists(client, newerEventId);
    const catalogAfter = await catalogCounts(client);
    const catalogUnchanged = catalogTables.every(
      (table) => catalogAfter[table] === catalogBefore[table],
    );
    const active = await client.query<{ email: string; disabled: boolean }>(
      `SELECT u.email, p.disabled
       FROM users u JOIN admin_profiles p ON p.user_id = u.id
       WHERE u.id = $1`,
      [activeUserId],
    );
    const activeAdminIntact =
      active.rows[0]?.email === activeEmail && active.rows[0]?.disabled === false;
    const anonymised = await client.query<{ email: string; disabled: boolean }>(
      `SELECT u.email, p.disabled
       FROM users u JOIN admin_profiles p ON p.user_id = u.id
       WHERE u.id = $1`,
      [disabledUserId],
    );
    const disabledAdminAnonymised =
      (anonymised.rows[0]?.email ?? '').endsWith(`@${ANONYMISED_EMAIL_DOMAIN}`) &&
      anonymised.rows[0]?.disabled === true;
    verification = {
      status:
        boundaryRetained &&
        olderDeleted &&
        newerUnchanged &&
        catalogUnchanged &&
        activeAdminIntact &&
        disabledAdminAnonymised
          ? 'pass'
          : 'fail',
      boundaryRetained,
      olderDeleted,
      newerUnchanged,
      catalogUnchanged,
      activeAdminIntact,
      disabledAdminAnonymised,
    };
    await client.query('ROLLBACK');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  await writeAuditEvent(pool, {
    action: 'retention.verification',
    actorUserId,
    entity: 'retention',
    metadata: { ...verification },
  });
  return verification;
}

export async function exportAdminData(
  databaseUrl: string,
  options: AdminDataRequestOptions,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<AdminDataExport> {
  const email = normaliseEmail(options.email);
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const target = await findAdminTarget(client, email);
    const user = await client.query<{
      id: string;
      name: string;
      email: string;
      email_verified: boolean;
      image: string | null;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT id, name, email, email_verified, image, created_at, updated_at
       FROM users WHERE id = $1`,
      [target.id],
    );
    const profile = await client.query<{
      disabled: boolean;
      created_at: Date;
      updated_at: Date;
    }>('SELECT disabled, created_at, updated_at FROM admin_profiles WHERE user_id = $1', [
      target.id,
    ]);
    const accounts = await client.query<{
      id: string;
      provider_id: string;
      account_id: string;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT id, provider_id, account_id, created_at, updated_at
       FROM accounts WHERE user_id = $1 ORDER BY created_at ASC, id ASC`,
      [target.id],
    );
    const sessions = await client.query<{
      id: string;
      expires_at: Date;
      created_at: Date;
      updated_at: Date;
      ip_address: string | null;
      user_agent: string | null;
    }>(
      `SELECT id, expires_at, created_at, updated_at, ip_address, user_agent
       FROM sessions WHERE user_id = $1 ORDER BY created_at ASC, id ASC`,
      [target.id],
    );
    const auditEvents = await client.query<{
      id: string;
      action: string;
      entity: string | null;
      metadata: Record<string, unknown>;
      created_at: Date;
    }>(
      `SELECT id, action, entity, metadata, created_at
       FROM audit_events
       WHERE actor_user_id = $1 OR metadata->>'email' = $2
       ORDER BY created_at ASC, id ASC`,
      [target.id, email],
    );
    const loginFailures = await client.query<{
      throttle_key: string;
      failure_count: number;
      window_started_at: Date;
      updated_at: Date;
    }>(
      `SELECT throttle_key, failure_count, window_started_at, updated_at
       FROM login_failures WHERE split_part(throttle_key, '|', 1) = $1
       ORDER BY updated_at ASC, throttle_key ASC`,
      [email],
    );
    const verifications = await client.query<{
      id: string;
      identifier: string;
      expires_at: Date;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT id, identifier, expires_at, created_at, updated_at
       FROM verifications WHERE identifier = $1 ORDER BY created_at ASC, id ASC`,
      [email],
    );
    const userRow = user.rows[0];
    const profileRow = profile.rows[0];
    if (!userRow || !profileRow) {
      throw new Error('Admin account not found');
    }
    const exported: AdminDataExport = {
      user: {
        id: userRow.id,
        name: userRow.name,
        email: userRow.email,
        emailVerified: userRow.email_verified,
        image: userRow.image,
        createdAt: toIsoString(userRow.created_at),
        updatedAt: toIsoString(userRow.updated_at),
      },
      adminProfile: {
        disabled: profileRow.disabled,
        createdAt: toIsoString(profileRow.created_at),
        updatedAt: toIsoString(profileRow.updated_at),
      },
      accounts: accounts.rows.map((row) => ({
        id: row.id,
        providerId: row.provider_id,
        accountId: row.account_id,
        createdAt: toIsoString(row.created_at),
        updatedAt: toIsoString(row.updated_at),
      })),
      sessions: sessions.rows.map((row) => ({
        id: row.id,
        expiresAt: toIsoString(row.expires_at),
        createdAt: toIsoString(row.created_at),
        updatedAt: toIsoString(row.updated_at),
        ipAddress: row.ip_address,
        userAgent: row.user_agent,
      })),
      auditEvents: auditEvents.rows.map((row) => ({
        id: row.id,
        action: row.action,
        entity: row.entity,
        metadata: row.metadata,
        createdAt: toIsoString(row.created_at),
      })),
      loginFailures: loginFailures.rows.map((row) => ({
        throttleKey: row.throttle_key,
        failureCount: Number(row.failure_count),
        windowStartedAt: toIsoString(row.window_started_at),
        updatedAt: toIsoString(row.updated_at),
      })),
      verifications: verifications.rows.map((row) => ({
        id: row.id,
        identifier: row.identifier,
        expiresAt: toIsoString(row.expires_at),
        createdAt: toIsoString(row.created_at),
        updatedAt: toIsoString(row.updated_at),
      })),
    };
    await writeAuditEvent(client, {
      action: 'retention.admin.export',
      actorUserId: options.actorUserId,
      entity: 'admin',
      metadata: {
        targetUserId: target.id,
        requestReference: options.requestReference,
        counts: {
          accounts: exported.accounts.length,
          sessions: exported.sessions.length,
          auditEvents: exported.auditEvents.length,
          loginFailures: exported.loginFailures.length,
          verifications: exported.verifications.length,
        },
      },
    });
    await client.query('COMMIT');
    return exported;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function deleteAdminData(
  databaseUrl: string,
  options: AdminDataRequestOptions,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<AdminDataDeletionResult> {
  const email = normaliseEmail(options.email);
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const target = await findAdminTarget(client, email);
    const counts = await anonymiseAdmin(client, target.id, target.email);
    await writeAuditEvent(client, {
      action: 'retention.admin.deletion',
      actorUserId: options.actorUserId,
      entity: 'admin',
      metadata: {
        targetUserId: target.id,
        requestReference: options.requestReference,
        counts,
      },
    });
    await client.query('COMMIT');
    return {
      targetUserId: target.id,
      anonymisedAdmins: 1,
      deletedAccounts: counts.accounts,
      deletedSessions: counts.sessions,
      deletedLoginFailures: counts.loginFailures,
      deletedVerifications: counts.verifications,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function listRecentRetentionAudit(
  databaseUrl: string,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<RecentRetentionAuditEntry[]> {
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const result = await pool.query<{ id: string; action: string; created_at: Date }>(
    `SELECT id, action, created_at
     FROM audit_events
     WHERE action = ANY($1::text[])
     ORDER BY created_at DESC, id DESC
     LIMIT 10`,
    [RETENTION_ACTIONS],
  );
  return result.rows.map((row) => ({
    id: row.id,
    action: row.action,
    createdAt: toIsoString(row.created_at),
  }));
}
