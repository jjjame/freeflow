import type { PoolClient } from 'pg';
import { writeAuditEvent } from './audit';
import type { DatabaseSslMode } from './config';
import { getSharedPool } from './db/pool';
import { syncLockKey } from './import';
import { createLogger } from './logger';

export type ChannelDeletionErrorCode = 'invalid' | 'not_found' | 'retryable' | 'failed';

export class ChannelDeletionError extends Error {
  readonly code: ChannelDeletionErrorCode;

  constructor(code: ChannelDeletionErrorCode) {
    super(code);
    this.name = 'ChannelDeletionError';
    this.code = code;
  }
}

export interface ChannelDeletionRequestInput {
  channelId: string;
}

export interface ChannelDeletionConfirmation {
  channelId: string;
  youtubeChannelId: string;
  displayName: string;
}

export interface DeleteChannelInput {
  channelId: string;
  actorUserId: string;
}

export interface DeleteChannelResult {
  status: 'deleted' | 'absent';
  channelId: string;
  youtubeChannelId: string | null;
  displayName: string | null;
  deletedRoutineCount: number;
  deletedImportRunCount: number;
}

interface ChannelRow {
  id: string;
  youtube_channel_id: string;
  display_name: string;
}

interface RoutineRow {
  id: string;
  youtube_video_id: string;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function databaseErrorCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code: unknown }).code)
    : '';
}

function absentResult(channelId: string): DeleteChannelResult {
  return {
    status: 'absent',
    channelId,
    youtubeChannelId: null,
    displayName: null,
    deletedRoutineCount: 0,
    deletedImportRunCount: 0,
  };
}

async function deleteRoutineDependents(client: PoolClient, routineIds: string[]): Promise<void> {
  if (routineIds.length === 0) {
    return;
  }
  await client.query('DELETE FROM routine_tags WHERE routine_id = ANY($1::uuid[])', [routineIds]);
  await client.query('DELETE FROM routine_tag_proposals WHERE routine_id = ANY($1::uuid[])', [
    routineIds,
  ]);
  await client.query(`DELETE FROM audit_events WHERE metadata->>'routineId' = ANY($1::text[])`, [
    routineIds,
  ]);
}

export async function requestChannelDelete(
  databaseUrl: string,
  input: ChannelDeletionRequestInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<ChannelDeletionConfirmation> {
  const channelId = input.channelId.trim();
  if (!uuidPattern.test(channelId)) {
    throw new ChannelDeletionError('not_found');
  }
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  try {
    const result = await pool.query<ChannelRow>(
      'SELECT id, youtube_channel_id, display_name FROM channels WHERE id = $1',
      [channelId],
    );
    const row = result.rows[0];
    if (!row) {
      throw new ChannelDeletionError('not_found');
    }
    return {
      channelId: row.id,
      youtubeChannelId: row.youtube_channel_id,
      displayName: row.display_name,
    };
  } catch (error) {
    if (error instanceof ChannelDeletionError) {
      throw error;
    }
    throw new ChannelDeletionError('failed');
  }
}

export async function deleteChannel(
  databaseUrl: string,
  input: DeleteChannelInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<DeleteChannelResult> {
  const channelId = input.channelId.trim();
  if (!uuidPattern.test(channelId)) {
    throw new ChannelDeletionError('not_found');
  }
  const logger = createLogger({ role: 'web', identifier: 'channel-deletion' });
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  let client: PoolClient | undefined;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '5000ms'");
    await client.query('SELECT pg_advisory_xact_lock($1)', [syncLockKey]);
    await client.query("SET LOCAL lock_timeout = '15000ms'");
    const existing = await client.query<ChannelRow>(
      'SELECT id, youtube_channel_id, display_name FROM channels WHERE id = $1 FOR UPDATE',
      [channelId],
    );
    const channel = existing.rows[0];
    if (!channel) {
      await client.query('COMMIT');
      return absentResult(channelId);
    }

    const actor = await client.query(
      `SELECT u.id
         FROM users u
         JOIN admin_profiles p ON p.user_id = u.id
        WHERE u.id = $1 AND p.disabled = false`,
      [input.actorUserId],
    );
    if (!actor.rowCount) {
      throw new ChannelDeletionError('invalid');
    }

    const routines = await client.query<RoutineRow>(
      'SELECT id, youtube_video_id FROM routines WHERE channel_id = $1 FOR UPDATE',
      [channelId],
    );
    const routineIds = routines.rows.map((row) => row.id);
    const videoIds = routines.rows.map((row) => row.youtube_video_id);

    await deleteRoutineDependents(client, routineIds);
    await client.query(
      `DELETE FROM audit_events WHERE entity = 'channel' AND metadata->>'channelId' = $1`,
      [channel.id],
    );
    const importRuns = await client.query('DELETE FROM import_runs WHERE channel_id = $1', [
      channel.id,
    ]);
    await client.query(
      `DELETE FROM import_issues
        WHERE source_item_id = ANY($1::text[])
          AND run_id IN (SELECT id FROM import_runs WHERE channel_id IS NULL)`,
      [[channel.youtube_channel_id, ...videoIds]],
    );
    await client.query('DELETE FROM routines WHERE channel_id = $1', [channel.id]);
    await client.query('DELETE FROM channels WHERE id = $1', [channel.id]);
    await writeAuditEvent(client, {
      action: 'channel.deleted',
      actorUserId: input.actorUserId,
      entity: 'channel_deletion',
      metadata: {
        youtubeChannelId: channel.youtube_channel_id,
        displayName: channel.display_name,
        deletedRoutineCount: routineIds.length,
      },
    });
    await client.query('COMMIT');
    logger.info('channel.deleted', {
      deletedRoutineCount: routineIds.length,
      deletedImportRunCount: importRuns.rowCount ?? 0,
    });
    return {
      status: 'deleted',
      channelId: channel.id,
      youtubeChannelId: channel.youtube_channel_id,
      displayName: channel.display_name,
      deletedRoutineCount: routineIds.length,
      deletedImportRunCount: importRuns.rowCount ?? 0,
    };
  } catch (error) {
    if (client) {
      await client.query('ROLLBACK').catch(() => undefined);
    }
    const mapped =
      error instanceof ChannelDeletionError
        ? error
        : new ChannelDeletionError(databaseErrorCode(error) === '55P03' ? 'retryable' : 'failed');
    logger.error('channel.delete.failed', new Error(mapped.code), { reason: mapped.code });
    throw mapped;
  } finally {
    client?.release();
  }
}
