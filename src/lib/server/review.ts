import type { PoolClient } from 'pg';
import {
  findPublicationIssues,
  ReviewError,
  type ReviewRoutine,
  type ReviewRoutineSummary,
  type ReviewStatus,
  type ReviewTag,
} from '../review';
import type { TagKind } from '../taxonomy';
import { writeAuditEvent } from './audit';
import type { DatabaseSslMode } from './config';
import { getSharedPool } from './db/pool';

export interface SaveReviewRoutineInput {
  routineId: string;
  expectedVersion: number;
  title: string;
  tagIds: string[];
  actorUserId: string;
}

export interface PublishRoutineInput {
  routineId: string;
  expectedVersion: number;
  title: string;
  tagIds: string[];
  actorUserId: string;
}

export interface UnpublishRoutineInput {
  routineId: string;
  expectedVersion: number;
  actorUserId: string;
}

export interface SetGeneralDailyInput {
  routineId: string;
  expectedVersion: number;
  generalDaily: boolean;
  actorUserId: string;
}

interface ReviewSummaryRow {
  id: string;
  title: string;
  status: ReviewStatus;
  version: number;
  youtube_video_id: string;
  channel_name: string;
  duration_seconds: number;
  general_daily: boolean;
}

interface ReviewRow extends ReviewSummaryRow {
  channel_id: string;
  channel_youtube_id: string;
  source_title: string;
  source_description: string;
  source_status: ReviewRoutine['sourceStatus'];
  classification: ReviewRoutine['classification'];
  last_audit_action: string | null;
  last_audit_at: Date | string | null;
}

interface LockedRoutineRow {
  id: string;
  title: string;
  version: number;
  youtube_video_id: string;
  channel_name: string;
  channel_youtube_id: string;
  duration_seconds: number;
  general_daily: boolean;
}

interface TagRow {
  id: string;
  kind: TagKind;
  name: string;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toSummary(row: ReviewSummaryRow): ReviewRoutineSummary {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    version: Number(row.version),
    youtubeVideoId: row.youtube_video_id,
    channelName: row.channel_name,
    durationSeconds: row.duration_seconds,
    generalDaily: row.general_daily,
  };
}

function toTag(row: TagRow): ReviewTag {
  return { id: row.id, kind: row.kind, name: row.name };
}

async function loadTags(
  database: Pick<PoolClient, 'query'>,
  routineId: string,
): Promise<ReviewTag[]> {
  const result = await database.query<TagRow>(
    `SELECT t.id, t.kind, t.name
       FROM routine_tags rt
       JOIN tags t ON t.id = rt.tag_id
      WHERE rt.routine_id = $1
      ORDER BY t.kind, lower(t.name), t.id`,
    [routineId],
  );
  return result.rows.map(toTag);
}

function databaseErrorCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code: unknown }).code)
    : '';
}

function translateError(error: unknown): unknown {
  if (error instanceof ReviewError) {
    return error;
  }
  const code = databaseErrorCode(error);
  if (code === '23503' || code === '23514' || code === '22P02' || code === '22001') {
    return new ReviewError('invalid');
  }
  return error;
}

async function requireEnabledActor(client: PoolClient, actorUserId: string): Promise<void> {
  const result = await client.query(
    `SELECT 1
       FROM users u
       JOIN admin_profiles p ON p.user_id = u.id
      WHERE u.id = $1 AND p.disabled = false
      LIMIT 1`,
    [actorUserId],
  );
  if (!result.rowCount) {
    throw new ReviewError('invalid');
  }
}

async function lockRoutine(client: PoolClient, routineId: string): Promise<LockedRoutineRow> {
  if (!uuidPattern.test(routineId)) {
    throw new ReviewError('not_found');
  }
  const result = await client.query<LockedRoutineRow>(
    `SELECT r.id, r.title, r.version, r.youtube_video_id,
            c.display_name AS channel_name, c.youtube_channel_id AS channel_youtube_id,
            r.duration_seconds, r.general_daily
       FROM routines r
       JOIN channels c ON c.id = r.channel_id
      WHERE r.id = $1
      FOR UPDATE OF r`,
    [routineId],
  );
  const row = result.rows[0];
  if (!row) {
    throw new ReviewError('not_found');
  }
  return row;
}

async function validateTagIds(client: PoolClient, tagIds: string[]): Promise<string[]> {
  const unique = [...new Set(tagIds)];
  if (unique.some((tagId) => !uuidPattern.test(tagId))) {
    throw new ReviewError('invalid');
  }
  if (unique.length === 0) {
    return [];
  }
  const result = await client.query<{ id: string }>(
    'SELECT id FROM tags WHERE id = ANY($1::uuid[])',
    [unique],
  );
  if (result.rowCount !== unique.length) {
    throw new ReviewError('invalid');
  }
  return unique;
}

async function replaceTags(client: PoolClient, routineId: string, tagIds: string[]): Promise<void> {
  await client.query('DELETE FROM routine_tags WHERE routine_id = $1', [routineId]);
  for (const tagId of tagIds) {
    await client.query('INSERT INTO routine_tags (routine_id, tag_id) VALUES ($1, $2)', [
      routineId,
      tagId,
    ]);
  }
}

export async function listReviewRoutines(
  databaseUrl: string,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<ReviewRoutineSummary[]> {
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const result = await pool.query<ReviewSummaryRow>(
    `SELECT r.id, r.title, r.status, r.version, r.youtube_video_id,
            c.display_name AS channel_name, r.duration_seconds, r.general_daily
       FROM routines r
       JOIN channels c ON c.id = r.channel_id
      ORDER BY r.updated_at DESC, r.id ASC`,
  );
  return result.rows.map(toSummary);
}

export async function getReviewRoutine(
  databaseUrl: string,
  routineId: string,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<ReviewRoutine | null> {
  const id = routineId.trim();
  if (!uuidPattern.test(id)) {
    return null;
  }
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const result = await pool.query<ReviewRow>(
    `SELECT r.id, r.title, r.status, r.version, r.youtube_video_id,
            c.id AS channel_id, c.display_name AS channel_name,
            c.youtube_channel_id AS channel_youtube_id,
            r.source_title, r.source_description, r.source_status, r.classification,
            r.duration_seconds, r.general_daily,
            a.action AS last_audit_action, a.created_at AS last_audit_at
       FROM routines r
       JOIN channels c ON c.id = r.channel_id
       LEFT JOIN LATERAL (
         SELECT action, created_at
           FROM audit_events
          WHERE entity = 'routine' AND metadata->>'routineId' = r.id::text
          ORDER BY created_at DESC, ctid DESC
          LIMIT 1
       ) a ON true
      WHERE r.id = $1`,
    [id],
  );
  const row = result.rows[0];
  if (!row) {
    return null;
  }
  const tags = await loadTags(pool, row.id);
  return {
    ...toSummary(row),
    channelId: row.channel_id,
    channelYoutubeId: row.channel_youtube_id,
    sourceTitle: row.source_title,
    sourceDescription: row.source_description,
    sourceStatus: row.source_status,
    classification: row.classification,
    tags,
    publicationIssues: findPublicationIssues({
      youtubeVideoId: row.youtube_video_id,
      title: row.title,
      channelName: row.channel_name,
      channelYoutubeId: row.channel_youtube_id,
      durationSeconds: row.duration_seconds,
    }),
    lastAuditAction: row.last_audit_action,
    lastAuditAt: row.last_audit_at === null ? null : new Date(row.last_audit_at).toISOString(),
  };
}

export async function saveReviewRoutine(
  databaseUrl: string,
  input: SaveReviewRoutineInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<ReviewRoutine> {
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await requireEnabledActor(client, input.actorUserId);
    const routine = await lockRoutine(client, input.routineId.trim());
    if (Number(routine.version) !== input.expectedVersion) {
      throw new ReviewError('conflict');
    }
    const title = input.title.trim();
    if (!title) {
      throw new ReviewError('validation', ['missing_title']);
    }
    const tagIds = await validateTagIds(client, input.tagIds);
    await client.query(
      `UPDATE routines
          SET title = $2, version = version + 1, updated_at = now()
        WHERE id = $1`,
      [routine.id, title],
    );
    await replaceTags(client, routine.id, tagIds);
    await writeAuditEvent(client, {
      action: 'routine.editorial.updated',
      actorUserId: input.actorUserId,
      entity: 'routine',
      metadata: {
        routineId: routine.id,
        title,
        tagIds,
        previousTitle: routine.title,
      },
    });
    await client.query('COMMIT');
    const saved = await getReviewRoutine(databaseUrl, routine.id, databaseSsl);
    if (!saved) {
      throw new ReviewError('not_found');
    }
    return saved;
  } catch (error) {
    await client.query('ROLLBACK');
    throw translateError(error);
  } finally {
    client.release();
  }
}

export async function publishRoutine(
  databaseUrl: string,
  input: PublishRoutineInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<ReviewRoutine> {
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await requireEnabledActor(client, input.actorUserId);
    const routine = await lockRoutine(client, input.routineId.trim());
    if (Number(routine.version) !== input.expectedVersion) {
      throw new ReviewError('conflict');
    }
    const title = input.title.trim();
    const tagIds = await validateTagIds(client, input.tagIds);
    const issues = findPublicationIssues({
      youtubeVideoId: routine.youtube_video_id,
      title,
      channelName: routine.channel_name,
      channelYoutubeId: routine.channel_youtube_id,
      durationSeconds: routine.duration_seconds,
    });
    if (issues.length > 0) {
      throw new ReviewError('validation', issues);
    }
    await client.query(
      `UPDATE routines
          SET title = $2, status = 'published', version = version + 1, updated_at = now()
        WHERE id = $1`,
      [routine.id, title],
    );
    await replaceTags(client, routine.id, tagIds);
    await writeAuditEvent(client, {
      action: 'routine.published',
      actorUserId: input.actorUserId,
      entity: 'routine',
      metadata: {
        routineId: routine.id,
        title,
        tagIds,
        status: 'published',
        previousTitle: routine.title,
      },
    });
    await client.query('COMMIT');
    const published = await getReviewRoutine(databaseUrl, routine.id, databaseSsl);
    if (!published) {
      throw new ReviewError('not_found');
    }
    return published;
  } catch (error) {
    await client.query('ROLLBACK');
    throw translateError(error);
  } finally {
    client.release();
  }
}

export async function unpublishRoutine(
  databaseUrl: string,
  input: UnpublishRoutineInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<ReviewRoutine> {
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await requireEnabledActor(client, input.actorUserId);
    const routine = await lockRoutine(client, input.routineId.trim());
    if (Number(routine.version) !== input.expectedVersion) {
      throw new ReviewError('conflict');
    }
    await client.query(
      `UPDATE routines
          SET status = 'unpublished', version = version + 1, updated_at = now()
        WHERE id = $1`,
      [routine.id],
    );
    await writeAuditEvent(client, {
      action: 'routine.unpublished',
      actorUserId: input.actorUserId,
      entity: 'routine',
      metadata: {
        routineId: routine.id,
        status: 'unpublished',
        previousTitle: routine.title,
      },
    });
    await client.query('COMMIT');
    const unpublished = await getReviewRoutine(databaseUrl, routine.id, databaseSsl);
    if (!unpublished) {
      throw new ReviewError('not_found');
    }
    return unpublished;
  } catch (error) {
    await client.query('ROLLBACK');
    throw translateError(error);
  } finally {
    client.release();
  }
}

export async function setGeneralDaily(
  databaseUrl: string,
  input: SetGeneralDailyInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<ReviewRoutine> {
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await requireEnabledActor(client, input.actorUserId);
    const routine = await lockRoutine(client, input.routineId.trim());
    if (Number(routine.version) !== input.expectedVersion) {
      throw new ReviewError('conflict');
    }
    await client.query(
      `UPDATE routines
          SET general_daily = $2, version = version + 1, updated_at = now()
        WHERE id = $1`,
      [routine.id, input.generalDaily],
    );
    await writeAuditEvent(client, {
      action: 'routine.general_pool.updated',
      actorUserId: input.actorUserId,
      entity: 'routine',
      metadata: {
        routineId: routine.id,
        generalDaily: input.generalDaily,
        previousGeneralDaily: routine.general_daily,
      },
    });
    await client.query('COMMIT');
    const saved = await getReviewRoutine(databaseUrl, routine.id, databaseSsl);
    if (!saved) {
      throw new ReviewError('not_found');
    }
    return saved;
  } catch (error) {
    await client.query('ROLLBACK');
    throw translateError(error);
  } finally {
    client.release();
  }
}
