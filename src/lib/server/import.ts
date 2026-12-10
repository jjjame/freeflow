import { setTimeout as delay } from 'node:timers/promises';
import type { Pool } from 'pg';
import type { SourceStatus } from '../catalog';
import type { TagKind } from '../taxonomy';
import type { DatabaseSslMode } from './config';
import { getSharedPool } from './db/pool';
import { matchRoutineTags, type TagAliasTag } from '../tag-rules';
import { classifySourceText, validateSourceCandidate, type SourceCandidate } from './import-rules';
import type { Logger } from './logger';
import type { SentryClient } from './sentry';
import { classifySourceAvailability } from './source-check';
import {
  YoutubeRequestError,
  type UploadPlaylistItem,
  type YoutubeClient,
  type YoutubeVideo,
} from './youtube';

export type ImportRunStatus = 'completed' | 'failed' | 'skipped';

export interface SyncOptions {
  databaseUrl: string;
  databaseSsl?: DatabaseSslMode;
  client: YoutubeClient;
  logger?: Logger;
  retryDelayMs?: number;
  sentry?: SentryClient;
}

export interface SyncRunResult {
  runId: string;
  channelId: string | null;
  status: ImportRunStatus;
}

export interface SyncResult {
  status: ImportRunStatus;
  runs: SyncRunResult[];
}

interface ChannelRow {
  id: string;
  youtube_channel_id: string;
}

interface RoutineRow {
  id: string;
  channel_id: string;
  youtube_video_id: string;
  source_status: SourceStatus;
}

interface TagAliasRow {
  id: string;
  kind: TagKind;
  name: string;
  alias: string | null;
}

const videoBatchSize = 50;
export const syncLockKey = 734021;
const maxChannelAttempts = 3;
const defaultRetryDelayMs = 1000;

function chunk<T>(values: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }
  return chunks;
}

function candidateFor(item: UploadPlaylistItem, video: YoutubeVideo | undefined): SourceCandidate {
  return {
    playlistItemId: item.playlistItemId,
    videoId: item.videoId,
    channelId: video?.channelId ?? item.channelId,
    title: video?.title ?? item.title,
    description: video?.description ?? item.description,
    duration: video?.duration,
    liveBroadcastContent: video?.liveBroadcastContent ?? item.liveBroadcastContent,
    uploadStatus: video?.uploadStatus,
    privacyStatus: video?.privacyStatus,
    embeddable: video?.embeddable,
  };
}

async function recordIssue(
  database: Pick<Pool, 'query'>,
  runId: string,
  sourceItemId: string,
  reasonCode: string,
): Promise<void> {
  await database.query(
    `INSERT INTO import_issues (run_id, source_item_id, reason_code) VALUES ($1, $2, $3)`,
    [runId, sourceItemId, reasonCode],
  );
}

async function markRunFailed(pool: Pool, runId: string): Promise<void> {
  await pool.query(`UPDATE import_runs SET status = 'failed', finished_at = now() WHERE id = $1`, [
    runId,
  ]);
}

async function loadTagAliases(pool: Pool): Promise<TagAliasTag[]> {
  const result = await pool.query<TagAliasRow>(
    `SELECT t.id, t.kind, t.name, a.alias
       FROM tags t
       LEFT JOIN tag_aliases a ON a.tag_id = t.id
      ORDER BY t.id, a.normalized_alias`,
  );
  const byId = new Map<string, TagAliasTag>();
  for (const row of result.rows) {
    const tag = byId.get(row.id) ?? {
      id: row.id,
      kind: row.kind,
      name: row.name,
      aliases: [],
    };
    if (row.alias !== null) {
      tag.aliases.push(row.alias);
    }
    byId.set(row.id, tag);
  }
  return [...byId.values()];
}

async function processItem(
  pool: Pool,
  runId: string,
  channel: ChannelRow,
  candidate: SourceCandidate,
  video: YoutubeVideo | undefined,
  tags: TagAliasTag[],
  logger: Logger | undefined,
): Promise<void> {
  const validation = validateSourceCandidate(candidate, channel.youtube_channel_id);
  if (!validation.valid) {
    const videoId = candidate.videoId;
    let handled = false;
    if (videoId) {
      let withdrawn = false;
      let previousSourceStatus: SourceStatus | undefined;
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const existing = await client.query<RoutineRow>(
          'SELECT id, channel_id, youtube_video_id, source_status FROM routines WHERE youtube_video_id = $1 FOR UPDATE',
          [videoId],
        );
        const routine = existing.rows[0];
        if (routine && routine.channel_id === channel.id) {
          const outcome = classifySourceAvailability(videoId, video === undefined ? [] : [video]);
          if (outcome === 'unavailable' && routine.source_status === 'available') {
            await client.query(
              `UPDATE routines
                  SET source_status = 'unavailable', updated_at = now()
                WHERE id = $1`,
              [routine.id],
            );
            withdrawn = true;
            previousSourceStatus = routine.source_status;
          }
          await recordIssue(client, runId, validation.sourceItemId, validation.reason);
          await client.query('COMMIT');
          handled = true;
        } else {
          await client.query('ROLLBACK');
        }
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
      if (withdrawn) {
        logger?.info('import.item.source_withdrawn', {
          runId,
          channelId: channel.youtube_channel_id,
          videoId,
          previousSourceStatus,
          sourceStatus: 'unavailable',
        });
      }
    }
    if (handled) {
      logger?.info('import.item.rejected', {
        runId,
        channelId: channel.youtube_channel_id,
        videoId: validation.sourceItemId,
        reason: validation.reason,
      });
      return;
    }
    await recordIssue(pool, runId, validation.sourceItemId, validation.reason);
    logger?.info('import.item.rejected', {
      runId,
      channelId: channel.youtube_channel_id,
      videoId: validation.sourceItemId,
      reason: validation.reason,
    });
    return;
  }

  const source = validation.source;
  const classification = classifySourceText({
    title: source.title,
    description: source.description,
  });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query<RoutineRow>(
      'SELECT id, channel_id, youtube_video_id, source_status FROM routines WHERE youtube_video_id = $1 FOR UPDATE',
      [source.videoId],
    );
    const routine = existing.rows[0];

    if (routine) {
      if (routine.channel_id !== channel.id) {
        await client.query(
          `INSERT INTO import_issues (run_id, source_item_id, reason_code) VALUES ($1, $2, $3)`,
          [runId, source.videoId, 'identity_conflict'],
        );
        await client.query('COMMIT');
        logger?.warn('import.item.rejected', {
          runId,
          channelId: channel.youtube_channel_id,
          videoId: source.videoId,
          reason: 'identity_conflict',
        });
        return;
      }
      const previousSourceStatus = routine.source_status;
      await client.query(
        `UPDATE routines
            SET source_title = $2,
                source_description = $3,
                duration_seconds = $4,
                classification = $5,
                source_status = 'available',
                updated_at = now()
          WHERE id = $1`,
        [routine.id, source.title, source.description, source.durationSeconds, classification],
      );
      await client.query('COMMIT');
      if (previousSourceStatus !== 'available') {
        logger?.info('import.item.source_restored', {
          runId,
          channelId: channel.youtube_channel_id,
          videoId: source.videoId,
          previousSourceStatus,
          sourceStatus: 'available',
        });
      }
      logger?.info('import.item.refreshed', {
        runId,
        channelId: channel.youtube_channel_id,
        videoId: source.videoId,
      });
      return;
    }

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO routines (
         youtube_video_id, channel_id, title, source_title, source_description,
         duration_seconds, status, source_status, classification
       ) VALUES ($1, $2, $3, $3, $4, $5, 'draft', 'available', $6)
       RETURNING id`,
      [
        source.videoId,
        channel.id,
        source.title,
        source.description,
        source.durationSeconds,
        classification,
      ],
    );
    const routineId = inserted.rows[0]?.id;
    if (!routineId) {
      throw new Error('Failed to insert routine');
    }
    const matched = matchRoutineTags({
      title: source.title,
      description: source.description,
      tags,
    });
    for (const tag of matched) {
      await client.query(
        `INSERT INTO routine_tags (routine_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [routineId, tag.id],
      );
    }
    await client.query('COMMIT');
    logger?.info('import.item.imported', {
      runId,
      channelId: channel.youtube_channel_id,
      videoId: source.videoId,
      classification,
    });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function syncChannel(
  pool: Pool,
  runId: string,
  channel: ChannelRow,
  youtube: YoutubeClient,
  tags: TagAliasTag[],
  logger: Logger | undefined,
): Promise<void> {
  const playlistId = await youtube.resolveUploadsPlaylistId(channel.youtube_channel_id);
  const items: UploadPlaylistItem[] = [];
  let pageToken: string | undefined;
  do {
    const page = await youtube.listUploads(playlistId, pageToken);
    items.push(...page.items);
    pageToken = page.nextPageToken ?? undefined;
  } while (pageToken);

  const storedRoutines = await pool.query<RoutineRow>(
    'SELECT id, channel_id, youtube_video_id, source_status FROM routines WHERE channel_id = $1',
    [channel.id],
  );

  const uploadVideoIds = new Set<string>();
  const videoIds: string[] = [];
  for (const item of items) {
    const videoId = item.videoId;
    if (videoId && !uploadVideoIds.has(videoId)) {
      uploadVideoIds.add(videoId);
      videoIds.push(videoId);
    }
  }
  for (const routine of storedRoutines.rows) {
    const videoId = routine.youtube_video_id;
    if (videoId && !uploadVideoIds.has(videoId) && !videoIds.includes(videoId)) {
      videoIds.push(videoId);
    }
  }
  const videosById = new Map<string, YoutubeVideo>();
  for (const batch of chunk(videoIds, videoBatchSize)) {
    const videos = await youtube.getVideos(batch);
    for (const video of videos) {
      if (video.videoId) {
        videosById.set(video.videoId, video);
      }
    }
  }

  for (const item of items) {
    const video = item.videoId ? videosById.get(item.videoId) : undefined;
    await processItem(pool, runId, channel, candidateFor(item, video), video, tags, logger);
  }

  for (const routine of storedRoutines.rows) {
    const videoId = routine.youtube_video_id;
    if (!videoId || uploadVideoIds.has(videoId)) {
      continue;
    }
    const video = videosById.get(videoId);
    if (video?.channelId !== undefined && video.channelId !== channel.youtube_channel_id) {
      logger?.warn('import.item.rejected', {
        runId,
        channelId: channel.youtube_channel_id,
        videoId,
        reason: 'identity_conflict',
      });
      continue;
    }
    const outcome = classifySourceAvailability(videoId, video === undefined ? [] : [video]);
    if (outcome === 'unknown') {
      continue;
    }
    await pool.query(
      `UPDATE routines
          SET source_status = $2, updated_at = now()
        WHERE id = $1`,
      [routine.id, outcome],
    );
    if (outcome !== routine.source_status) {
      logger?.info('import.item.source_status_changed', {
        runId,
        channelId: channel.youtube_channel_id,
        videoId,
        previousSourceStatus: routine.source_status,
        sourceStatus: outcome,
      });
    }
  }
}

export async function runSync(options: SyncOptions): Promise<SyncResult> {
  const pool = getSharedPool({
    role: 'jobs',
    databaseUrl: options.databaseUrl,
    databaseSsl: options.databaseSsl ?? 'disable',
  });
  const lockClient = await pool.connect();
  let lockAcquired = false;
  try {
    const lock = await lockClient.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS locked',
      [syncLockKey],
    );
    lockAcquired = lock.rows[0]?.locked === true;
    if (!lockAcquired) {
      const inserted = await pool.query<{ id: string }>(
        `INSERT INTO import_runs (status, finished_at) VALUES ('skipped', now()) RETURNING id`,
      );
      const runId = inserted.rows[0]?.id;
      if (!runId) {
        throw new Error('Failed to create import run');
      }
      options.logger?.info('import.run.skipped', {
        runId,
        status: 'skipped',
        reason: 'already_running',
      });
      return { status: 'skipped', runs: [{ runId, channelId: null, status: 'skipped' }] };
    }

    const checkInId = options.sentry?.beginCheckIn('freeflow-sync');
    const checkInStartedAt = Date.now();
    const finishCheckIn = (status: 'ok' | 'error') => {
      if (options.sentry && checkInId !== undefined) {
        options.sentry.finishCheckIn(
          checkInId,
          'freeflow-sync',
          status,
          Math.max(0, Date.now() - checkInStartedAt),
        );
      }
    };

    const runs: SyncRunResult[] = [];
    let activeRunId: string | undefined;
    let activeChannelId: string | undefined;

    try {
      const channels = await pool.query<ChannelRow>(
        'SELECT id, youtube_channel_id FROM channels WHERE enabled = true ORDER BY id',
      );
      const tags = await loadTagAliases(pool);
      let failed = false;
      for (const channel of channels.rows) {
        const inserted = await pool.query<{ id: string }>(
          `INSERT INTO import_runs (status, channel_id) VALUES ('running', $1) RETURNING id`,
          [channel.id],
        );
        const runId = inserted.rows[0]?.id;
        if (!runId) {
          throw new Error('Failed to create import run');
        }
        activeRunId = runId;
        activeChannelId = channel.id;
        let channelFailed = false;
        for (let attempt = 1; attempt <= maxChannelAttempts; attempt += 1) {
          try {
            await syncChannel(pool, runId, channel, options.client, tags, options.logger);
            break;
          } catch (error) {
            if (!(error instanceof YoutubeRequestError)) {
              throw error;
            }
            if (attempt < maxChannelAttempts) {
              const retryDelayMs = options.retryDelayMs ?? defaultRetryDelayMs;
              if (retryDelayMs > 0) {
                await delay(retryDelayMs);
              }
              continue;
            }
            channelFailed = true;
            failed = true;
            await recordIssue(pool, runId, channel.youtube_channel_id, 'request_failed');
            options.sentry?.captureException(error, {
              requestId: runId,
              job: 'sync',
              channelId: channel.youtube_channel_id,
              reason: 'request_failed',
            });
            options.logger?.warn('import.channel.failed', {
              runId,
              channelId: channel.youtube_channel_id,
              reason: 'request_failed',
              attempts: attempt,
            });
            break;
          }
        }
        const status: ImportRunStatus = channelFailed ? 'failed' : 'completed';
        if (channelFailed) {
          await markRunFailed(pool, runId);
          options.logger?.warn('import.run.failed', {
            runId,
            channelId: channel.youtube_channel_id,
            status,
          });
        } else {
          await pool.query(
            `UPDATE import_runs SET status = 'completed', finished_at = now() WHERE id = $1`,
            [runId],
          );
          options.logger?.info('import.run.completed', {
            runId,
            channelId: channel.youtube_channel_id,
            status,
          });
        }
        runs.push({ runId, channelId: channel.id, status });
        activeRunId = undefined;
        activeChannelId = undefined;
      }
      const status: ImportRunStatus = failed ? 'failed' : 'completed';
      finishCheckIn(status === 'failed' ? 'error' : 'ok');
      return { status, runs };
    } catch (error) {
      if (activeRunId !== undefined) {
        try {
          await markRunFailed(pool, activeRunId);
        } catch {
          options.logger?.warn('import.run.failure_not_recorded', { runId: activeRunId });
        }
        runs.push({ runId: activeRunId, channelId: activeChannelId ?? null, status: 'failed' });
      }
      finishCheckIn('error');
      options.logger?.error('import.run.failed', error, {
        runId: activeRunId,
        status: 'failed',
      });
      return { status: 'failed', runs };
    }
  } finally {
    if (lockAcquired) {
      try {
        await lockClient.query('SELECT pg_advisory_unlock($1)', [syncLockKey]);
      } finally {
        lockClient.release();
      }
    } else {
      lockClient.release();
    }
  }
}
