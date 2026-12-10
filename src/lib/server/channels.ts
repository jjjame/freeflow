import type { Pool } from 'pg';
import { isCanonicalChannelId } from '../channel-identity';
import {
  isValidYoutubeChannelId,
  normalizeChannelDisplayName,
  normalizeYoutubeChannelId,
  type ChannelDefault,
  type ChannelDefaultInput,
  type ChannelImportProfile,
  type ChannelRecord,
  type ChannelWithDefaults,
} from '../channels';
import type { TagKind } from '../taxonomy';
import { writeAuditEvent } from './audit';
import type { DatabaseSslMode } from './config';
import { getSharedPool } from './db/pool';

export type ChannelLookupOutcome = 'resolved' | 'no_key' | 'no_match' | 'failed';

export interface RegisterChannelInput {
  youtubeChannelId: string;
  youtubeHandle?: string | null;
  displayName: string;
  defaults: ChannelDefaultInput[];
  actorUserId: string;
  method: 'lookup-single' | 'lookup-selected' | 'manual';
  lookupOutcome?: ChannelLookupOutcome;
}

export interface UpdateChannelDefaultsInput {
  channelId: string;
  defaults: ChannelDefaultInput[];
  expectedUpdatedAt: string;
  actorUserId: string;
}

export interface SetChannelEnabledInput {
  channelId: string;
  enabled: boolean;
  actorUserId: string;
}

export interface ChannelEnabledState {
  channel: ChannelWithDefaults;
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

type Queryable = Pick<Pool, 'query'>;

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
  tag_id: string | null;
  kind: TagKind | null;
  tag_name: string | null;
  last_audit_action: string | null;
  last_audit_at: Date | string | null;
}

interface DefaultRow {
  tag_id: string;
  kind: TagKind;
  tag_name: string;
}

interface TagRow {
  id: string;
  kind: TagKind;
  name: string;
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

function toDefault(tagId: string, kind: TagKind, tagName: string): ChannelDefault {
  return { kind, tagId, tagName };
}

async function validateDefaultTags(
  database: Queryable,
  defaults: ChannelDefaultInput[],
): Promise<ChannelDefault[]> {
  if (defaults.length === 0) {
    return [];
  }
  if (defaults.some((item) => !uuidPattern.test(item.tagId))) {
    throw new ChannelError('invalid');
  }
  const ids = [...new Set(defaults.map((item) => item.tagId))];
  const result = await database.query<TagRow>(
    'SELECT id, kind, name FROM tags WHERE id = ANY($1::uuid[])',
    [ids],
  );
  const tagsById = new Map(result.rows.map((row) => [row.id, row]));
  const validated: ChannelDefault[] = [];
  const seen = new Set<string>();
  for (const item of defaults) {
    const tag = tagsById.get(item.tagId);
    if (!tag || tag.kind !== item.kind) {
      throw new ChannelError('invalid');
    }
    const key = `${item.kind}:${item.tagId}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    validated.push(toDefault(tag.id, tag.kind, tag.name));
  }
  return validated;
}

async function loadDefaults(database: Queryable, channelId: string): Promise<ChannelDefault[]> {
  const result = await database.query<DefaultRow>(
    `SELECT d.tag_id, d.kind, t.name AS tag_name
       FROM channel_default_tags d
       JOIN tags t ON t.id = d.tag_id
      WHERE d.channel_id = $1
      ORDER BY d.kind, lower(t.name), d.tag_id`,
    [channelId],
  );
  return result.rows.map((row) => toDefault(row.tag_id, row.kind, row.tag_name));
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
): Promise<ChannelWithDefaults[]> {
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const result = await pool.query<ChannelListRow>(
    `SELECT c.id, c.youtube_channel_id, c.youtube_handle, c.display_name, c.enabled,
            c.created_at, c.updated_at,
            d.tag_id, d.kind, t.name AS tag_name,
            a.action AS last_audit_action, a.created_at AS last_audit_at
       FROM channels c
       LEFT JOIN LATERAL (
         SELECT action, created_at
           FROM audit_events
          WHERE entity = 'channel' AND metadata->>'channelId' = c.id::text
          ORDER BY created_at DESC, ctid DESC
          LIMIT 1
       ) a ON true
       LEFT JOIN channel_default_tags d ON d.channel_id = c.id
       LEFT JOIN tags t ON t.id = d.tag_id
      ORDER BY lower(c.display_name), c.id, d.kind, lower(t.name), d.tag_id`,
  );
  const channels = new Map<string, ChannelWithDefaults>();
  for (const row of result.rows) {
    let channel = channels.get(row.id);
    if (!channel) {
      channel = {
        ...toChannel(row),
        defaults: [],
        lastAuditAction: row.last_audit_action,
        lastAuditAt: row.last_audit_at === null ? null : new Date(row.last_audit_at).toISOString(),
      };
      channels.set(row.id, channel);
    }
    if (row.tag_id !== null && row.kind !== null && row.tag_name !== null) {
      channel.defaults.push(toDefault(row.tag_id, row.kind, row.tag_name));
    }
  }
  return [...channels.values()];
}

export async function registerChannel(
  databaseUrl: string,
  input: RegisterChannelInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<ChannelWithDefaults> {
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
    const defaults = await validateDefaultTags(client, input.defaults);
    const existing = await client.query<{ display_name: string }>(
      'SELECT display_name FROM channels WHERE youtube_channel_id = $1 LIMIT 1',
      [youtubeChannelId],
    );
    if (existing.rowCount) {
      throw new ChannelError('duplicate', existing.rows[0]?.display_name);
    }
    const inserted = await client.query<ChannelRow>(
      `INSERT INTO channels (youtube_channel_id, youtube_handle, display_name)
       VALUES ($1, $2, $3)
       RETURNING id, youtube_channel_id, youtube_handle, display_name, enabled, created_at, updated_at`,
      [youtubeChannelId, youtubeHandle, displayName],
    );
    const row = inserted.rows[0];
    if (!row) {
      throw new ChannelError('invalid');
    }
    for (const item of defaults) {
      await client.query(
        'INSERT INTO channel_default_tags (channel_id, tag_id, kind) VALUES ($1, $2, $3)',
        [row.id, item.tagId, item.kind],
      );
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
        defaults,
      },
    });
    await client.query('COMMIT');
    return { ...toChannel(row), defaults };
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

export async function updateChannelDefaults(
  databaseUrl: string,
  input: UpdateChannelDefaultsInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<ChannelWithDefaults> {
  const channelId = input.channelId.trim();
  if (!uuidPattern.test(channelId)) {
    throw new ChannelError('not_found');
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
    const previousDefaults = await loadDefaults(client, row.id);
    const defaults = await validateDefaultTags(client, input.defaults);
    const advanced = await client.query<ChannelRow>(
      `UPDATE channels
          SET updated_at = GREATEST(now(), updated_at + interval '1 millisecond')
        WHERE id = $1 AND updated_at = $2
        RETURNING id, youtube_channel_id, youtube_handle, display_name, enabled, created_at,
                  updated_at`,
      [row.id, row.updated_at_token],
    );
    const updatedRow = advanced.rows[0];
    if (!updatedRow) {
      throw new ChannelError('conflict');
    }
    await client.query('DELETE FROM channel_default_tags WHERE channel_id = $1', [row.id]);
    for (const item of defaults) {
      await client.query(
        'INSERT INTO channel_default_tags (channel_id, tag_id, kind) VALUES ($1, $2, $3)',
        [row.id, item.tagId, item.kind],
      );
    }
    await writeAuditEvent(client, {
      action: 'channel.defaults.updated',
      actorUserId: input.actorUserId,
      entity: 'channel',
      metadata: {
        channelId: row.id,
        youtubeChannelId: row.youtube_channel_id,
        defaults,
        previousDefaults,
      },
    });
    await client.query('COMMIT');
    return { ...toChannel(updatedRow), defaults };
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
    if (row.enabled === input.enabled) {
      const unchangedDefaults = await loadDefaults(client, row.id);
      await client.query('COMMIT');
      return {
        channel: { ...toChannel(row), defaults: unchangedDefaults },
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
    const defaults = await loadDefaults(client, row.id);
    await client.query('COMMIT');
    return {
      channel: { ...toChannel(updatedRow), defaults },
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
): Promise<ChannelImportProfile | null> {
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
  return {
    channel: toChannel(row),
    defaults: await loadDefaults(pool, row.id),
  };
}
