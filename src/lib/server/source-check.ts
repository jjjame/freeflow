import { readFileSync } from 'node:fs';
import type { SourceStatus } from '../catalog';
import { writeAuditEvent } from './audit';
import type { DatabaseSslMode } from './config';
import { getSharedPool } from './db/pool';
import type { Logger } from './logger';
import {
  createYoutubeClient,
  YoutubeRequestError,
  type YoutubeClient,
  type YoutubeVideo,
} from './youtube';

export type SourceAvailabilityOutcome = 'available' | 'unavailable' | 'unknown';

export type SourceCheckFailure = 'request_failed' | 'invalid_metadata';

export interface SourceCheckResult {
  routineId: string;
  previousSourceStatus: SourceStatus;
  sourceStatus: SourceStatus;
  outcome: SourceAvailabilityOutcome;
  failure?: SourceCheckFailure;
}

export type SourceCheckErrorCode = 'forbidden' | 'not_found';

export class SourceCheckError extends Error {
  readonly code: SourceCheckErrorCode;

  constructor(code: SourceCheckErrorCode) {
    super(code);
    this.name = 'SourceCheckError';
    this.code = code;
  }
}

export interface RoutineSourceCheckOptions {
  databaseUrl: string;
  databaseSsl?: DatabaseSslMode;
  routineId: string;
  client: YoutubeClient;
  actorUserId?: string;
  logger?: Logger;
}

export interface SourceStatusCounts {
  available: number;
  unavailable: number;
}

export interface SourceCheckClientOptions {
  env?: Record<string, string | undefined>;
  client?: YoutubeClient;
  fetch?: typeof fetch;
  logger?: Logger;
}

interface SourceCheckRoutineRow {
  id: string;
  youtube_video_id: string;
  source_status: SourceStatus;
}

interface SourceStatusRow {
  source_status: SourceStatus;
  count: number;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const deletedUploadStatuses = new Set(['deleted', 'failed', 'rejected']);
const defaultYoutubeApiBaseUrl = 'https://www.googleapis.com/youtube/v3';
const fixtureFilePath = '.git/tech-lead/source-check-fixtures.json';
const fixtureSequences = new Map<string, string[]>();

function parseFixtureJson(raw: string | undefined): Map<string, string[]> | null {
  if (!raw) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return null;
  }
  const fixtures = new Map<string, string[]>();
  for (const [videoId, value] of Object.entries(parsed)) {
    if (!Array.isArray(value)) {
      continue;
    }
    const outcomes = value.filter((entry): entry is string => typeof entry === 'string');
    if (outcomes.length > 0) {
      fixtures.set(videoId, outcomes);
    }
  }
  return fixtures.size > 0 ? fixtures : null;
}

function parseFixtures(env: Record<string, string | undefined>): Map<string, string[]> | null {
  return parseFixtureJson(env.YOUTUBE_SOURCE_CHECK_FIXTURES);
}

function fileFixtures(): Map<string, string[]> | null {
  try {
    return parseFixtureJson(readFileSync(`${process.cwd()}/${fixtureFilePath}`, 'utf8'));
  } catch {
    return null;
  }
}

function takeFixtureOutcome(videoId: string, fixtures: Map<string, string[]>): string | undefined {
  let sequence = fixtureSequences.get(videoId);
  if (!sequence) {
    const initial = fixtures.get(videoId);
    if (!initial) {
      return undefined;
    }
    sequence = [...initial];
    fixtureSequences.set(videoId, sequence);
  }
  return sequence.shift();
}

function availableFixtureVideo(videoId: string): YoutubeVideo {
  return { videoId, privacyStatus: 'public', embeddable: true };
}

function realClientFor(
  env: Record<string, string | undefined>,
  fetchImpl?: typeof fetch,
): YoutubeClient | null {
  const apiKey = env.YOUTUBE_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }
  const baseUrl =
    env.NODE_ENV === 'production'
      ? defaultYoutubeApiBaseUrl
      : env.YOUTUBE_API_BASE_URL?.trim() || defaultYoutubeApiBaseUrl;
  return createYoutubeClient({ apiKey, baseUrl, fetch: fetchImpl });
}

function fixtureClient(fixtures: Map<string, string[]>, real: YoutubeClient | null): YoutubeClient {
  return {
    async resolveUploadsPlaylistId(channelId) {
      if (real) {
        return real.resolveUploadsPlaylistId(channelId);
      }
      throw new YoutubeRequestError();
    },
    async listUploads(playlistId, pageToken) {
      if (real) {
        return real.listUploads(playlistId, pageToken);
      }
      throw new YoutubeRequestError();
    },
    async getVideos(videoIds) {
      const videos: YoutubeVideo[] = [];
      for (const videoId of videoIds) {
        const outcome = takeFixtureOutcome(videoId, fixtures);
        if (outcome === 'error') {
          throw new YoutubeRequestError();
        }
        if (outcome === 'available') {
          videos.push(availableFixtureVideo(videoId));
          continue;
        }
        if (outcome === 'unavailable') {
          continue;
        }
        if (real) {
          videos.push(...(await real.getVideos([videoId])));
          continue;
        }
        throw new YoutubeRequestError();
      }
      return videos;
    },
  };
}

export function classifySourceAvailability(
  requestedVideoId: string,
  videos: YoutubeVideo[] | undefined,
): SourceAvailabilityOutcome {
  if (videos === undefined) {
    return 'unknown';
  }
  const video = videos.find((entry) => entry.videoId === requestedVideoId);
  if (!video) {
    return videos.some((entry) => !entry.videoId) ? 'unknown' : 'unavailable';
  }
  if (!video.privacyStatus) {
    return 'unknown';
  }
  if (video.privacyStatus !== 'public') {
    return 'unavailable';
  }
  if (video.uploadStatus !== undefined && deletedUploadStatuses.has(video.uploadStatus)) {
    return 'unavailable';
  }
  if (video.embeddable === false) {
    return 'unavailable';
  }
  if (video.liveBroadcastContent === 'live' || video.liveBroadcastContent === 'upcoming') {
    return 'unavailable';
  }
  return 'available';
}

export async function checkRoutineSource(
  options: RoutineSourceCheckOptions,
): Promise<SourceCheckResult> {
  const routineId = options.routineId.trim();
  if (!uuidPattern.test(routineId)) {
    throw new SourceCheckError('not_found');
  }
  const pool = getSharedPool({
    role: 'web',
    databaseUrl: options.databaseUrl,
    databaseSsl: options.databaseSsl ?? 'disable',
  });
  if (options.actorUserId) {
    const actor = await pool.query(
      `SELECT 1
         FROM users u
         JOIN admin_profiles p ON p.user_id = u.id
        WHERE u.id = $1 AND p.disabled = false
        LIMIT 1`,
      [options.actorUserId],
    );
    if (!actor.rowCount) {
      throw new SourceCheckError('forbidden');
    }
  }
  const result = await pool.query<SourceCheckRoutineRow>(
    'SELECT id, youtube_video_id, source_status FROM routines WHERE id = $1',
    [routineId],
  );
  const routine = result.rows[0];
  if (!routine) {
    throw new SourceCheckError('not_found');
  }

  let videos: YoutubeVideo[];
  try {
    videos = await options.client.getVideos([routine.youtube_video_id]);
  } catch {
    options.logger?.warn('source.check.failed', {
      routineId: routine.id,
      videoId: routine.youtube_video_id,
      reason: 'request_failed',
    });
    return {
      routineId: routine.id,
      previousSourceStatus: routine.source_status,
      sourceStatus: routine.source_status,
      outcome: 'unknown',
      failure: 'request_failed',
    };
  }

  const outcome = classifySourceAvailability(routine.youtube_video_id, videos);
  if (outcome === 'unknown') {
    options.logger?.warn('source.check.failed', {
      routineId: routine.id,
      videoId: routine.youtube_video_id,
      reason: 'invalid_metadata',
    });
    return {
      routineId: routine.id,
      previousSourceStatus: routine.source_status,
      sourceStatus: routine.source_status,
      outcome: 'unknown',
      failure: 'invalid_metadata',
    };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE routines
          SET source_status = $2, updated_at = now()
        WHERE id = $1`,
      [routine.id, outcome],
    );
    if (options.actorUserId) {
      await writeAuditEvent(client, {
        action: 'routine.source.checked',
        actorUserId: options.actorUserId,
        entity: 'routine',
        metadata: {
          routineId: routine.id,
          previousSourceStatus: routine.source_status,
          sourceStatus: outcome,
        },
      });
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  options.logger?.info('source.check.updated', {
    routineId: routine.id,
    videoId: routine.youtube_video_id,
    previousSourceStatus: routine.source_status,
    sourceStatus: outcome,
  });

  return {
    routineId: routine.id,
    previousSourceStatus: routine.source_status,
    sourceStatus: outcome,
    outcome,
  };
}

export async function countSourceStatuses(
  databaseUrl: string,
  databaseSsl: DatabaseSslMode = 'disable',
  logger?: Logger,
): Promise<SourceStatusCounts> {
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const result = await pool.query<SourceStatusRow>(
    'SELECT source_status, count(*)::int AS count FROM routines GROUP BY source_status',
  );
  const counts: SourceStatusCounts = { available: 0, unavailable: 0 };
  for (const row of result.rows) {
    counts[row.source_status] = Number(row.count);
  }
  logger?.info('source.status.counted', { ...counts });
  return counts;
}

export function resolveSourceCheckClient(
  options: SourceCheckClientOptions = {},
): YoutubeClient | null {
  if (options.client) {
    return options.client;
  }
  const env = options.env ?? process.env;
  const real = realClientFor(env, options.fetch);
  if (env.NODE_ENV === 'production') {
    return real;
  }
  if (env.NODE_ENV !== 'development' && env.NODE_ENV !== 'test') {
    return real;
  }
  const fixtures = parseFixtures(env) ?? fileFixtures();
  if (!fixtures) {
    return real;
  }
  return fixtureClient(fixtures, real);
}

export function isSourceCheckConfigured(env: Record<string, string | undefined> = {}): boolean {
  return resolveSourceCheckClient({ env }) !== null;
}
