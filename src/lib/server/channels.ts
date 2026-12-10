import { isCanonicalChannelId } from '../channel-identity';
import {
  isValidYoutubeChannelId,
  normalizeChannelDisplayName,
  normalizeYoutubeChannelId,
  type ChannelListItem,
  type ChannelRecord,
} from '../channels';
import { writeAuditEvent } from './audit';
import type { DatabaseSslMode } from './config';
import { getSharedPool } from './db/pool';

export type ChannelLookupOutcome = 'resolved' | 'no_key' | 'no_match' | 'failed';

export interface RegisterChannelInput {
  youtubeChannelId: string;
  youtubeHandle?: string | null;
  displayName: string;
  enabled: boolean;
  actorUserId: string;
  method: 'lookup-single' | 'lookup-selected' | 'manual';
  lookupOutcome?: ChannelLookupOutcome;
}

export interface UpdateChannelInput {
  channelId: string;
  displayName: string;
  expectedUpdatedAt: string;
  actorUserId: string;
}

export interface SetChannelEnabledInput {
  channelId: string;
  enabled: boolean;
  expectedUpdatedAt: string;
  actorUserId: string;
}

export interface ChannelEnabledState {
  channel: ChannelRecord;
  changed: boolean;
  unpublishedRoutines: number;
}

export type ChannelErrorCode = 'invalid' | 'duplicate' | 'not_found' | 'conflict';

export class ChannelError extends Error {
  readonly code: ChannelErrorCode;
  readonly displayName?: string;

  constructor(code: ChannelErrorCode, displayName?: string) {
    super(code);
    this.name = 'ChannelError';
    this.code = code;
    this.displayName = displayName;
  }
}

interface ChannelRow {
  id: string;
  youtube_channel_id: string;
  youtube_handle: string | null;
  display_name: string;
  enabled: boolean;
  created_at: Date | string;
  updated_at: Date | string;
}

interface ChannelRowWithToken extends ChannelRow {
  updated_at_token: string;
}

interface ChannelListRow extends ChannelRow {
  last_audit_action: string | null;
  last_audit_at: Date | string | null;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toChannel(row: ChannelRow): ChannelRecord {
  return {
    id: row.id,
    youtubeChannelId: row.youtube_channel_id,
    youtubeHandle: row.youtube_handle,
    displayName: row.display_name,
    enabled: row.enabled,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function normalizeYoutubeHandle(value: string | null | undefined): string | null {
  const normalized = value?.trim().replace(/^@/, '').toLowerCase();
  return normalized ? normalized : null;
}

function databaseErrorCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code: unknown }).code)
    : '';
}

function translateError(error: unknown, uniqueCode: ChannelErrorCode): unknown {
  if (error instanceof ChannelError) {
    return error;
  }
  const code = databaseErrorCode(error);
  if (code === '23505') {
    return new ChannelError(uniqueCode);
  }
  if (code === '23503' || code === '23514' || code === '22P02' || code === '22001') {
    return new ChannelError('invalid');
  }
  return error;
}

export async function listChannels(
  databaseUrl: string,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<ChannelListItem[]> {
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const result = await pool.query<ChannelListRow>(
    `SELECT c.id, c.youtube_channel_id, c.youtube_handle, c.display_name, c.enabled,
            c.created_at, c.updated_at,
            a.action AS last_audit_action, a.created_at AS last_audit_at
       FROM channels c
       LEFT JOIN LATERAL (
         SELECT action, created_at
           FROM audit_events
          WHERE entity = 'channel' AND metadata->>'channelId' = c.id::text
          ORDER BY created_at DESC, ctid DESC
          LIMIT 1
       ) a ON true
      ORDER BY lower(c.display_name), c.id`,
  );
  return result.rows.map((row) => ({
    ...toChannel(row),
    lastAuditAction: row.last_audit_action,
    lastAuditAt: row.last_audit_at === null ? null : new Date(row.last_audit_at).toISOString(),
  }));
}

export async function registerChannel(
  databaseUrl: string,
  input: RegisterChannelInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<ChannelRecord> {
  const youtubeChannelId = normalizeYoutubeChannelId(input.youtubeChannelId);
  const youtubeHandle = normalizeYoutubeHandle(input.youtubeHandle);
  const displayName = normalizeChannelDisplayName(input.displayName);
  if (!isCanonicalChannelId(youtubeChannelId) || !displayName) {
    throw new ChannelError('invalid');
  }
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query<{ display_name: string }>(
      'SELECT display_name FROM channels WHERE youtube_channel_id = $1 LIMIT 1',
      [youtubeChannelId],
    );
    if (existing.rowCount) {
      throw new ChannelError('duplicate', existing.rows[0]?.display_name);
    }
    const inserted = await client.query<ChannelRow>(
      `INSERT INTO channels (youtube_channel_id, youtube_handle, display_name, enabled)
       VALUES ($1, $2, $3, $4)
       RETURNING id, youtube_channel_id, youtube_handle, display_name, enabled, created_at, updated_at`,
      [youtubeChannelId, youtubeHandle, displayName, input.enabled],
    );
    const row = inserted.rows[0];
    if (!row) {
      throw new ChannelError('invalid');
    }
    await writeAuditEvent(client, {
      action: 'channel.registered',
      actorUserId: input.actorUserId,
      entity: 'channel',
      metadata: {
        channelId: row.id,
        youtubeChannelId: row.youtube_channel_id,
        youtubeHandle,
        method: input.method,
        lookupOutcome: input.lookupOutcome ?? (input.method === 'manual' ? 'no_key' : 'resolved'),
        enabled: row.enabled,
      },
    });
    await client.query('COMMIT');
    return toChannel(row);
  } catch (error) {
    await client.query('ROLLBACK');
    if (!(error instanceof ChannelError) && databaseErrorCode(error) === '23505') {
      const existing = await client.query<{ display_name: string }>(
        'SELECT display_name FROM channels WHERE youtube_channel_id = $1 LIMIT 1',
        [youtubeChannelId],
      );
      throw new ChannelError('duplicate', existing.rows[0]?.display_name);
    }
    throw translateError(error, 'duplicate');
  } finally {
    client.release();
  }
}

export async function updateChannel(
  databaseUrl: string,
  input: UpdateChannelInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<ChannelRecord> {
  const channelId = input.channelId.trim();
  if (!uuidPattern.test(channelId)) {
    throw new ChannelError('not_found');
  }
  const displayName = normalizeChannelDisplayName(input.displayName);
  if (!displayName) {
    throw new ChannelError('invalid');
  }
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query<ChannelRowWithToken>(
      `SELECT id, youtube_channel_id, youtube_handle, display_name, enabled, created_at, updated_at,
              updated_at::text AS updated_at_token
         FROM channels WHERE id = $1`,
      [channelId],
    );
    const row = existing.rows[0];
    if (!row) {
      throw new ChannelError('not_found');
    }
    if (new Date(row.updated_at).toISOString() !== input.expectedUpdatedAt) {
      throw new ChannelError('conflict');
    }
    const advanced = await client.query<ChannelRow>(
      `UPDATE channels
          SET display_name = $2,
              updated_at = GREATEST(now(), updated_at + interval '1 millisecond')
        WHERE id = $1 AND updated_at = $3
        RETURNING id, youtube_channel_id, youtube_handle, display_name, enabled, created_at,
                  updated_at`,
      [row.id, displayName, row.updated_at_token],
    );
    const updatedRow = advanced.rows[0];
    if (!updatedRow) {
      throw new ChannelError('conflict');
    }
    await writeAuditEvent(client, {
      action: 'channel.updated',
      actorUserId: input.actorUserId,
      entity: 'channel',
      metadata: {
        channelId: row.id,
        youtubeChannelId: row.youtube_channel_id,
        displayName,
        previousDisplayName: row.display_name,
      },
    });
    await client.query('COMMIT');
    return toChannel(updatedRow);
  } catch (error) {
    await client.query('ROLLBACK');
    throw translateError(error, 'invalid');
  } finally {
    client.release();
  }
}

export async function setChannelEnabled(
  databaseUrl: string,
  input: SetChannelEnabledInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<ChannelEnabledState> {
  const channelId = input.channelId.trim();
  if (!uuidPattern.test(channelId)) {
    throw new ChannelError('not_found');
  }
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const actor = await client.query(
      `SELECT u.id
         FROM users u
         JOIN admin_profiles p ON p.user_id = u.id
        WHERE u.id = $1 AND p.disabled = false`,
      [input.actorUserId],
    );
    if (!actor.rowCount) {
      throw new ChannelError('invalid');
    }
    const existing = await client.query<ChannelRow>(
      `SELECT id, youtube_channel_id, youtube_handle, display_name, enabled, created_at, updated_at
         FROM channels WHERE id = $1 FOR UPDATE`,
      [channelId],
    );
    const row = existing.rows[0];
    if (!row) {
      throw new ChannelError('not_found');
    }
    if (new Date(row.updated_at).toISOString() !== input.expectedUpdatedAt) {
      throw new ChannelError('conflict');
    }
    if (row.enabled === input.enabled) {
      await client.query('COMMIT');
      return {
        channel: toChannel(row),
        changed: false,
        unpublishedRoutines: 0,
      };
    }
    let unpublishedRoutines = 0;
    if (!input.enabled) {
      const unpublished = await client.query(
        `UPDATE routines
            SET status = 'unpublished', version = version + 1, updated_at = now()
          WHERE channel_id = $1 AND status = 'published'`,
        [row.id],
      );
      unpublishedRoutines = unpublished.rowCount ?? 0;
    }
    const advanced = await client.query<ChannelRow>(
      `UPDATE channels
          SET enabled = $2,
              updated_at = GREATEST(now(), updated_at + interval '1 millisecond')
        WHERE id = $1
        RETURNING id, youtube_channel_id, youtube_handle, display_name, enabled, created_at,
                  updated_at`,
      [row.id, input.enabled],
    );
    const updatedRow = advanced.rows[0];
    if (!updatedRow) {
      throw new ChannelError('not_found');
    }
    await writeAuditEvent(client, {
      action: input.enabled ? 'channel.enabled' : 'channel.disabled',
      actorUserId: input.actorUserId,
      entity: 'channel',
      metadata: {
        channelId: row.id,
        youtubeChannelId: row.youtube_channel_id,
        enabled: input.enabled,
        previousEnabled: row.enabled,
        unpublishedRoutines,
      },
    });
    await client.query('COMMIT');
    return {
      channel: toChannel(updatedRow),
      changed: true,
      unpublishedRoutines,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw translateError(error, 'invalid');
  } finally {
    client.release();
  }
}

export async function getChannelImportProfile(
  databaseUrl: string,
  youtubeChannelId: string,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<ChannelRecord | null> {
  const normalized = normalizeYoutubeChannelId(youtubeChannelId);
  if (!isValidYoutubeChannelId(normalized)) {
    return null;
  }
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const result = await pool.query<ChannelRow>(
    `SELECT id, youtube_channel_id, youtube_handle, display_name, enabled, created_at, updated_at
       FROM channels WHERE youtube_channel_id = $1`,
    [normalized],
  );
  const row = result.rows[0];
  if (!row) {
    return null;
  }
  return toChannel(row);
}
