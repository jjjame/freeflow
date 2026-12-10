import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REVIEW_SEED_CHANNELS, SEEDED_CHANNELS } from '../../src/lib/catalog-fixture';
import { SAFE_PREFERENCES, type VisitorPreferences } from '../../src/lib/local-data';
import { writeAuditEvent } from '../../src/lib/server/audit';
import { getCatalogService } from '../../src/lib/server/catalog';
import { loadRoutinePage } from '../../src/lib/server/catalog-page';
import { registerChannel } from '../../src/lib/server/channels';
import {
  ChannelDeletionError,
  deleteChannel,
  requestChannelDelete,
  type DeleteChannelResult,
} from '../../src/lib/server/channel-deletion';
import { selectDailyRoutine } from '../../src/lib/server/daily';
import { runSync } from '../../src/lib/server/import';
import type { YoutubeClient } from '../../src/lib/server/youtube';
import { TEST_DATABASE_URL } from '../fixtures/database';
import { syncRuns } from '../fixtures/sync-runs';
import {
  asUploadsPage,
  asYoutubeVideos,
  recordedPlaylistItem,
  recordedVideo,
  type RecordedUpload,
} from '../fixtures/youtube';

const { Pool } = pg;

const pool = new Pool({ connectionString: TEST_DATABASE_URL });
const syncLockKey = 734021;
const deletionPauseLockKey = 884411;
const createdChannelIds = new Set<string>();
const createdYoutubeChannelIds = new Set<string>();
const createdRoutineIds = new Set<string>();
const createdRunIds = new Set<string>();
const seededChannels = [...SEEDED_CHANNELS, ...REVIEW_SEED_CHANNELS];

interface ChannelFixture {
  id: string;
  youtubeChannelId: string;
  displayName: string;
}

interface RoutineFixture {
  videoId: string;
  title: string;
  status?: 'draft' | 'published' | 'unpublished';
  sourceStatus?: 'available' | 'unavailable';
  generalDaily?: boolean;
  version?: number;
}

interface UploadFixture {
  videoId: string;
  title: string;
  duration?: string;
}

function uniqueToken(): string {
  return randomUUID().replaceAll('-', '').slice(0, 10);
}

function uniqueYoutubeChannelId(): string {
  return `UC${randomUUID().replaceAll('-', '').slice(0, 22)}`;
}

function uniqueVideoId(): string {
  return `v${randomUUID().replaceAll('-', '').slice(0, 10)}`;
}

async function query(text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  const result = await pool.query(text, values);
  return result.rows as Record<string, unknown>[];
}

async function seededAdminId(): Promise<string> {
  const rows = await query('SELECT id FROM users WHERE email = $1', ['admin@freeflow.test']);
  const id = rows[0]?.id;
  if (!id) {
    throw new Error('The seeded admin account is required');
  }
  return String(id);
}

async function disabledAdminId(): Promise<string> {
  const rows = await query('SELECT id FROM users WHERE email = $1', ['disabled@freeflow.test']);
  const id = rows[0]?.id;
  if (!id) {
    throw new Error('The seeded disabled admin account is required');
  }
  return String(id);
}

async function createChannelFixture(): Promise<ChannelFixture> {
  const channel = await registerChannel(TEST_DATABASE_URL, {
    youtubeChannelId: uniqueYoutubeChannelId(),
    displayName: `Deletion Channel ${uniqueToken()}`,
    enabled: true,
    actorUserId: await seededAdminId(),
    method: 'manual',
  });
  createdChannelIds.add(channel.id);
  createdYoutubeChannelIds.add(channel.youtubeChannelId);
  return {
    id: channel.id,
    youtubeChannelId: channel.youtubeChannelId,
    displayName: channel.displayName,
  };
}

async function insertRoutine(channelId: string, routine: RoutineFixture): Promise<string> {
  const inserted = await query(
    `INSERT INTO routines (
       youtube_video_id, channel_id, title, source_title, source_description,
       duration_seconds, status, source_status, classification, general_daily, version
     ) VALUES ($1, $2, $3, $3, '', 600, $4, $5, 'clear', $6, $7)
     RETURNING id`,
    [
      routine.videoId,
      channelId,
      routine.title,
      routine.status ?? 'published',
      routine.sourceStatus ?? 'available',
      routine.generalDaily ?? false,
      routine.version ?? 1,
    ],
  );
  const id = String(inserted[0]?.id);
  createdRoutineIds.add(id);
  return id;
}

async function seededTagId(kind: string, slug: string): Promise<string> {
  const rows = await query('SELECT id FROM tags WHERE kind::text = $1 AND slug = $2', [kind, slug]);
  const id = rows[0]?.id;
  if (!id) {
    throw new Error(`The seeded ${kind}/${slug} tag is required`);
  }
  return String(id);
}

async function attachRoutineTag(routineId: string, kind: string, slug: string): Promise<void> {
  await query('INSERT INTO routine_tags (routine_id, tag_id) VALUES ($1, $2)', [
    routineId,
    await seededTagId(kind, slug),
  ]);
}

async function attachRoutineTagProposal(
  routineId: string,
  kind: string,
  slug: string,
): Promise<void> {
  await query(
    `INSERT INTO routine_tag_proposals (routine_id, tag_id, origin, status)
     VALUES ($1, $2, 'suggest', 'pending')`,
    [routineId, await seededTagId(kind, slug)],
  );
}

async function insertImportRun(channelId: string | null): Promise<string> {
  const rows = await query(
    `INSERT INTO import_runs (status, channel_id) VALUES ('completed', $1) RETURNING id`,
    [channelId],
  );
  const id = String(rows[0]?.id);
  createdRunIds.add(id);
  return id;
}

async function insertImportIssue(runId: string, sourceItemId: string): Promise<void> {
  await query(
    `INSERT INTO import_issues (run_id, source_item_id, reason_code)
     VALUES ($1, $2, 'request_failed')`,
    [runId, sourceItemId],
  );
}

async function channelRow(channelId: string): Promise<Record<string, unknown> | undefined> {
  const rows = await query(
    'SELECT id, youtube_channel_id, display_name FROM channels WHERE id = $1',
    [channelId],
  );
  return rows[0];
}

async function deletionEventsFor(youtubeChannelId: string): Promise<Record<string, unknown>[]> {
  return query(
    `SELECT id, action, entity, actor_user_id, metadata, created_at
       FROM audit_events
      WHERE action = 'channel.deleted' AND metadata->>'youtubeChannelId' = $1`,
    [youtubeChannelId],
  );
}

async function captureDeletionError(operation: Promise<unknown>): Promise<ChannelDeletionError> {
  try {
    await operation;
  } catch (error) {
    expect(error).toBeInstanceOf(ChannelDeletionError);
    return error as ChannelDeletionError;
  }
  throw new Error('Expected the channel deletion to fail');
}

function recordedUpload(channelYoutubeId: string, upload: UploadFixture): RecordedUpload {
  return {
    playlistItem: recordedPlaylistItem(
      channelYoutubeId,
      upload.videoId,
      upload.title,
      'Imported description',
    ),
    video: recordedVideo(
      channelYoutubeId,
      upload.videoId,
      upload.title,
      'Imported description',
      upload.duration ?? 'PT10M',
    ),
  };
}

function createYoutubeClient(channelYoutubeId: string, uploads: UploadFixture[]): YoutubeClient {
  const playlistId = `UU-${channelYoutubeId}`;
  const recorded = uploads.map((upload) => recordedUpload(channelYoutubeId, upload));
  const videos = asYoutubeVideos(recorded);
  return {
    async resolveUploadsPlaylistId(requestedChannelId) {
      return `UU-${requestedChannelId}`;
    },
    async listUploads(requestedPlaylistId) {
      if (requestedPlaylistId !== playlistId) {
        return { items: [], nextPageToken: null };
      }
      return asUploadsPage(recorded);
    },
    async getVideos(videoIds) {
      return videos.filter(
        (video) => video.videoId !== undefined && videoIds.includes(video.videoId),
      );
    },
  };
}

async function waitForDeletionPause(
  deletion: Promise<DeleteChannelResult>,
  sequenceName: string,
): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const rows = await query(`SELECT is_called FROM ${sequenceName}`);
    if (rows[0]?.is_called === true) {
      return;
    }
    const state = await Promise.race([
      deletion.then(
        () => 'settled' as const,
        () => 'settled' as const,
      ),
      delay(10).then(() => 'pending' as const),
    ]);
    if (state === 'settled') {
      await deletion;
      throw new Error('The deletion transaction did not reach the pause probe');
    }
  }
  throw new Error('Timed out waiting for the deletion transaction to pause');
}

beforeAll(async () => {
  await query('UPDATE channels SET enabled = false WHERE id = ANY($1::uuid[])', [
    seededChannels.map((channel) => channel.id),
  ]);
});

afterAll(async () => {
  const channelIds = [...createdChannelIds];
  const youtubeChannelIds = [...createdYoutubeChannelIds];
  const routineIds = [...createdRoutineIds];
  const runIds = [...createdRunIds];
  await query('DELETE FROM routine_tag_proposals WHERE routine_id = ANY($1::uuid[])', [routineIds]);
  await query('DELETE FROM routine_tags WHERE routine_id = ANY($1::uuid[])', [routineIds]);
  await query('DELETE FROM routines WHERE id = ANY($1::uuid[]) OR channel_id = ANY($2::uuid[])', [
    routineIds,
    channelIds,
  ]);
  await query(
    `DELETE FROM audit_events
      WHERE metadata->>'channelId' = ANY($1::text[])
         OR metadata->>'routineId' = ANY($2::text[])
         OR metadata->>'youtubeChannelId' = ANY($3::text[])`,
    [channelIds, routineIds, youtubeChannelIds],
  );
  await query('DELETE FROM import_issues WHERE run_id = ANY($1::uuid[])', [runIds]);
  await query(
    'DELETE FROM import_runs WHERE id = ANY($1::uuid[]) OR channel_id = ANY($2::uuid[])',
    [runIds, channelIds],
  );
  await query('DELETE FROM channels WHERE id = ANY($1::uuid[])', [channelIds]);
  for (const channel of seededChannels) {
    await query('UPDATE channels SET enabled = $2 WHERE id = $1', [
      channel.id,
      channel.enabled ?? true,
    ]);
  }
  await pool.end();
});

describe('channel deletion migration', () => {
  it('indexes routines.channel_id', async () => {
    const indexes = await query(
      "SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'routines'",
    );

    expect(indexes.some((index) => /\(channel_id\)/.test(String(index.indexdef)))).toBe(true);
  });

  it('cascades routine_tags when a routine is deleted', async () => {
    const constraints = await query(
      `SELECT c.confdeltype
         FROM pg_constraint c
         JOIN pg_class t ON t.oid = c.conrelid
         JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
        WHERE t.relname = 'routine_tags' AND c.contype = 'f' AND a.attname = 'routine_id'`,
    );

    expect(constraints).toEqual([{ confdeltype: 'c' }]);
  });
});

describe('channel deletion confirmation data', () => {
  it('loads the named channel without changing any row', async () => {
    const channel = await createChannelFixture();
    const routineId = await insertRoutine(channel.id, {
      videoId: uniqueVideoId(),
      title: `Confirmation Routine ${uniqueToken()}`,
      status: 'published',
      version: 2,
    });
    const auditBefore = await query(
      "SELECT count(*)::int AS count FROM audit_events WHERE metadata->>'channelId' = $1",
      [channel.id],
    );

    const confirmation = await requestChannelDelete(TEST_DATABASE_URL, { channelId: channel.id });

    expect(confirmation).toEqual({
      channelId: channel.id,
      youtubeChannelId: channel.youtubeChannelId,
      displayName: channel.displayName,
    });
    expect(await channelRow(channel.id)).toMatchObject({ id: channel.id });
    expect(
      await query('SELECT id, status, version FROM routines WHERE id = $1', [routineId]),
    ).toEqual([{ id: routineId, status: 'published', version: 2 }]);
    expect(
      await query(
        "SELECT count(*)::int AS count FROM audit_events WHERE metadata->>'channelId' = $1",
        [channel.id],
      ),
    ).toEqual(auditBefore);
    expect(await deletionEventsFor(channel.youtubeChannelId)).toEqual([]);
  });
});

describe('channel deletion cascade', () => {
  it('deletes routines in draft published unpublished and unavailable states with their tags and proposals', async () => {
    const channel = await createChannelFixture();
    const draftId = await insertRoutine(channel.id, {
      videoId: uniqueVideoId(),
      title: `Draft ${uniqueToken()}`,
      status: 'draft',
    });
    const publishedId = await insertRoutine(channel.id, {
      videoId: uniqueVideoId(),
      title: `Published ${uniqueToken()}`,
      status: 'published',
      generalDaily: true,
    });
    const unpublishedId = await insertRoutine(channel.id, {
      videoId: uniqueVideoId(),
      title: `Unpublished ${uniqueToken()}`,
      status: 'unpublished',
    });
    const unavailableId = await insertRoutine(channel.id, {
      videoId: uniqueVideoId(),
      title: `Unavailable ${uniqueToken()}`,
      status: 'published',
      sourceStatus: 'unavailable',
    });
    const routineIds = [draftId, publishedId, unpublishedId, unavailableId];
    for (const routineId of routineIds) {
      await attachRoutineTag(routineId, 'body_focus', 'core');
    }
    await attachRoutineTagProposal(publishedId, 'equipment', 'blocks');

    const result = await deleteChannel(TEST_DATABASE_URL, {
      channelId: channel.id,
      actorUserId: await seededAdminId(),
    });

    expect(result).toMatchObject({
      status: 'deleted',
      channelId: channel.id,
      youtubeChannelId: channel.youtubeChannelId,
      displayName: channel.displayName,
      deletedRoutineCount: 4,
    });
    expect(await channelRow(channel.id)).toBeUndefined();
    expect(await query('SELECT id FROM routines WHERE id = ANY($1::uuid[])', [routineIds])).toEqual(
      [],
    );
    expect(
      await query('SELECT routine_id FROM routine_tags WHERE routine_id = ANY($1::uuid[])', [
        routineIds,
      ]),
    ).toEqual([]);
    expect(
      await query(
        'SELECT routine_id FROM routine_tag_proposals WHERE routine_id = ANY($1::uuid[])',
        [routineIds],
      ),
    ).toEqual([]);
  });

  it('deletes routine and channel audit events and keeps one non-channel-scoped deletion event', async () => {
    const actorUserId = await seededAdminId();
    const channel = await createChannelFixture();
    const publishedTitle = `Audited Published ${uniqueToken()}`;
    const draftTitle = `Audited Draft ${uniqueToken()}`;
    const publishedId = await insertRoutine(channel.id, {
      videoId: uniqueVideoId(),
      title: publishedTitle,
      status: 'published',
    });
    const draftId = await insertRoutine(channel.id, {
      videoId: uniqueVideoId(),
      title: draftTitle,
      status: 'draft',
    });
    await writeAuditEvent(pool, {
      action: 'routine.published',
      actorUserId,
      entity: 'routine',
      metadata: { routineId: publishedId, channelId: channel.id },
    });
    await writeAuditEvent(pool, {
      action: 'routine.updated',
      actorUserId,
      entity: 'routine',
      metadata: { routineId: draftId, channelId: channel.id },
    });
    await writeAuditEvent(pool, {
      action: 'channel.updated',
      actorUserId,
      entity: 'channel',
      metadata: { channelId: channel.id, youtubeChannelId: channel.youtubeChannelId },
    });
    const otherChannel = await createChannelFixture();
    await writeAuditEvent(pool, {
      action: 'channel.updated',
      actorUserId,
      entity: 'channel',
      metadata: { channelId: otherChannel.id, youtubeChannelId: otherChannel.youtubeChannelId },
    });

    await deleteChannel(TEST_DATABASE_URL, { channelId: channel.id, actorUserId });

    expect(
      await query(
        `SELECT action FROM audit_events
          WHERE metadata->>'routineId' = ANY($1::text[])
             OR (entity = 'channel' AND metadata->>'channelId' = $2)`,
        [[publishedId, draftId], channel.id],
      ),
    ).toEqual([]);
    expect(
      await query("SELECT action FROM audit_events WHERE metadata->>'channelId' = $1", [
        otherChannel.id,
      ]),
    ).toContainEqual({ action: 'channel.updated' });

    const events = await deletionEventsFor(channel.youtubeChannelId);
    expect(events).toHaveLength(1);
    const event = events[0] as Record<string, unknown>;
    expect(event).toMatchObject({
      action: 'channel.deleted',
      entity: 'channel_deletion',
      actor_user_id: actorUserId,
      metadata: {
        youtubeChannelId: channel.youtubeChannelId,
        displayName: channel.displayName,
        deletedRoutineCount: 2,
      },
    });
    expect(event.metadata).not.toHaveProperty('channelId');
    expect(Object.keys(event.metadata as Record<string, unknown>).sort()).toEqual([
      'deletedRoutineCount',
      'displayName',
      'youtubeChannelId',
    ]);
    expect(event.created_at).toBeTruthy();
    const serialised = JSON.stringify(events);
    expect(serialised).not.toContain(channel.id);
    expect(serialised).not.toContain(publishedTitle);
    expect(serialised).not.toContain(draftTitle);
  });

  it('removes per-channel import history and attributable legacy issues while keeping unattributable history', async () => {
    const channel = await createChannelFixture();
    const videoId = uniqueVideoId();
    await insertRoutine(channel.id, {
      videoId,
      title: `Imported ${uniqueToken()}`,
      status: 'published',
    });
    const channelRunId = await insertImportRun(channel.id);
    await insertImportIssue(channelRunId, `channel-issue-${uniqueToken()}`);
    const legacyRunId = await insertImportRun(null);
    const unrelatedIssue = `unrelated-${uniqueToken()}`;
    await insertImportIssue(legacyRunId, channel.youtubeChannelId);
    await insertImportIssue(legacyRunId, videoId);
    await insertImportIssue(legacyRunId, unrelatedIssue);
    const otherChannel = await createChannelFixture();
    const otherRunId = await insertImportRun(otherChannel.id);
    await insertImportIssue(otherRunId, `other-issue-${uniqueToken()}`);

    const result = await deleteChannel(TEST_DATABASE_URL, {
      channelId: channel.id,
      actorUserId: await seededAdminId(),
    });

    expect(result.deletedImportRunCount).toBe(1);
    expect(await query('SELECT id FROM import_runs WHERE id = $1', [channelRunId])).toEqual([]);
    expect(await query('SELECT id FROM import_issues WHERE run_id = $1', [channelRunId])).toEqual(
      [],
    );
    expect(await query('SELECT id FROM import_runs WHERE id = $1', [legacyRunId])).toHaveLength(1);
    const legacyIssues = await query(
      'SELECT source_item_id FROM import_issues WHERE run_id = $1 ORDER BY source_item_id',
      [legacyRunId],
    );
    expect(legacyIssues).toEqual([{ source_item_id: unrelatedIssue }]);
    expect(legacyIssues.map((issue) => issue.source_item_id)).not.toContain(
      channel.youtubeChannelId,
    );
    expect(legacyIssues.map((issue) => issue.source_item_id)).not.toContain(videoId);
    expect(await query('SELECT id FROM import_runs WHERE id = $1', [otherRunId])).toHaveLength(1);
  });

  it('keeps earlier deletion events when another channel is deleted', async () => {
    const actorUserId = await seededAdminId();
    const firstChannel = await createChannelFixture();
    const secondChannel = await createChannelFixture();
    await insertRoutine(firstChannel.id, {
      videoId: uniqueVideoId(),
      title: `First Event ${uniqueToken()}`,
      status: 'published',
    });
    await insertRoutine(secondChannel.id, {
      videoId: uniqueVideoId(),
      title: `Second Event ${uniqueToken()}`,
      status: 'published',
    });

    await deleteChannel(TEST_DATABASE_URL, { channelId: firstChannel.id, actorUserId });
    await deleteChannel(TEST_DATABASE_URL, { channelId: secondChannel.id, actorUserId });

    const firstEvents = await deletionEventsFor(firstChannel.youtubeChannelId);
    const secondEvents = await deletionEventsFor(secondChannel.youtubeChannelId);
    expect(firstEvents).toHaveLength(1);
    expect(secondEvents).toHaveLength(1);
    expect(firstEvents[0]?.metadata).toMatchObject({
      youtubeChannelId: firstChannel.youtubeChannelId,
      displayName: firstChannel.displayName,
      deletedRoutineCount: 1,
    });
  });
});

describe('channel deletion idempotency and concurrency', () => {
  it('reports an absent channel on a repeated delete without writing a second event', async () => {
    const actorUserId = await seededAdminId();
    const channel = await createChannelFixture();
    await insertRoutine(channel.id, {
      videoId: uniqueVideoId(),
      title: `Repeated ${uniqueToken()}`,
      status: 'published',
    });

    const first = await deleteChannel(TEST_DATABASE_URL, { channelId: channel.id, actorUserId });
    const eventsAfterFirst = await deletionEventsFor(channel.youtubeChannelId);
    const second = await deleteChannel(TEST_DATABASE_URL, { channelId: channel.id, actorUserId });

    expect(first.status).toBe('deleted');
    expect(second.status).toBe('absent');
    expect(await channelRow(channel.id)).toBeUndefined();
    expect(await deletionEventsFor(channel.youtubeChannelId)).toEqual(eventsAfterFirst);
    expect(eventsAfterFirst).toHaveLength(1);
  });

  it('serialises concurrent deletes into one deletion and one absent result', async () => {
    const actorUserId = await seededAdminId();
    const channel = await createChannelFixture();
    await insertRoutine(channel.id, {
      videoId: uniqueVideoId(),
      title: `Concurrent ${uniqueToken()}`,
      status: 'published',
    });

    const [first, second] = await Promise.all([
      deleteChannel(TEST_DATABASE_URL, { channelId: channel.id, actorUserId }),
      deleteChannel(TEST_DATABASE_URL, { channelId: channel.id, actorUserId }),
    ]);

    expect([first.status, second.status].sort()).toEqual(['absent', 'deleted']);
    expect(await channelRow(channel.id)).toBeUndefined();
    expect(await deletionEventsFor(channel.youtubeChannelId)).toHaveLength(1);
  });

  it('returns a retryable failure and no changes while the sync lock is held', async () => {
    const actorUserId = await seededAdminId();
    const channel = await createChannelFixture();
    const routineId = await insertRoutine(channel.id, {
      videoId: uniqueVideoId(),
      title: `Locked ${uniqueToken()}`,
      status: 'published',
    });
    await attachRoutineTag(routineId, 'body_focus', 'core');
    await writeAuditEvent(pool, {
      action: 'channel.updated',
      actorUserId,
      entity: 'channel',
      metadata: { channelId: channel.id },
    });
    const lockPool = new Pool({ connectionString: TEST_DATABASE_URL });
    const lockClient = await lockPool.connect();
    await lockClient.query('SELECT pg_advisory_lock($1)', [syncLockKey]);
    try {
      const error = await captureDeletionError(
        deleteChannel(TEST_DATABASE_URL, { channelId: channel.id, actorUserId }),
      );

      expect(error.code).toBe('retryable');
      expect(await channelRow(channel.id)).toMatchObject({ id: channel.id });
      expect(await query('SELECT id, status FROM routines WHERE id = $1', [routineId])).toEqual([
        { id: routineId, status: 'published' },
      ]);
      expect(
        await query(
          "SELECT action FROM audit_events WHERE entity = 'channel' AND metadata->>'channelId' = $1",
          [channel.id],
        ),
      ).toContainEqual({ action: 'channel.updated' });
      expect(await deletionEventsFor(channel.youtubeChannelId)).toEqual([]);
    } finally {
      await lockClient.query('SELECT pg_advisory_unlock($1)', [syncLockKey]);
      lockClient.release();
      await lockPool.end();
    }
  });

  it('rolls back every change when the transaction fails after deleting dependent rows', async () => {
    const actorUserId = await seededAdminId();
    const channel = await createChannelFixture();
    const routineId = await insertRoutine(channel.id, {
      videoId: uniqueVideoId(),
      title: `Rolled Back ${uniqueToken()}`,
      status: 'published',
    });
    await attachRoutineTag(routineId, 'body_focus', 'core');
    await attachRoutineTagProposal(routineId, 'equipment', 'blocks');
    await writeAuditEvent(pool, {
      action: 'channel.updated',
      actorUserId,
      entity: 'channel',
      metadata: { channelId: channel.id },
    });
    const token = uniqueToken();
    const sequenceName = `channel_deletion_fail_${token}`;
    const functionName = `channel_deletion_fail_fn_${token}`;
    const triggerName = `channel_deletion_fail_trigger_${token}`;
    await query(`CREATE SEQUENCE ${sequenceName} START 1`);
    await query(
      `CREATE FUNCTION ${functionName}() RETURNS trigger LANGUAGE plpgsql AS $$
         BEGIN
           PERFORM nextval('${sequenceName}');
           RAISE EXCEPTION 'forced channel deletion failure';
         END
       $$`,
    );
    await query(
      `CREATE TRIGGER ${triggerName} BEFORE DELETE ON channels FOR EACH ROW
       WHEN (OLD.id = '${channel.id}'::uuid) EXECUTE FUNCTION ${functionName}()`,
    );
    let failure: unknown;
    let probeCalled = false;
    try {
      await deleteChannel(TEST_DATABASE_URL, { channelId: channel.id, actorUserId });
    } catch (error) {
      failure = error;
    } finally {
      const probeRows = await query(`SELECT is_called FROM ${sequenceName}`);
      probeCalled = probeRows[0]?.is_called === true;
      await query(`DROP TRIGGER IF EXISTS ${triggerName} ON channels`);
      await query(`DROP FUNCTION IF EXISTS ${functionName}()`);
      await query(`DROP SEQUENCE IF EXISTS ${sequenceName}`);
    }

    expect(failure).toBeDefined();
    expect(probeCalled).toBe(true);
    expect(await channelRow(channel.id)).toMatchObject({ id: channel.id });
    expect(await query('SELECT id, status FROM routines WHERE id = $1', [routineId])).toEqual([
      { id: routineId, status: 'published' },
    ]);
    expect(
      await query('SELECT routine_id FROM routine_tags WHERE routine_id = $1', [routineId]),
    ).toEqual([{ routine_id: routineId }]);
    expect(
      await query('SELECT routine_id FROM routine_tag_proposals WHERE routine_id = $1', [
        routineId,
      ]),
    ).toEqual([{ routine_id: routineId }]);
    expect(
      await query(
        "SELECT action FROM audit_events WHERE entity = 'channel' AND metadata->>'channelId' = $1",
        [channel.id],
      ),
    ).toContainEqual({ action: 'channel.updated' });
    expect(await deletionEventsFor(channel.youtubeChannelId)).toEqual([]);
  });
});

describe('channel deletion authorisation', () => {
  it('rejects a non-admin actor and leaves the channel and routines unchanged', async () => {
    const channel = await createChannelFixture();
    const routineId = await insertRoutine(channel.id, {
      videoId: uniqueVideoId(),
      title: `Non Admin ${uniqueToken()}`,
      status: 'published',
    });

    const error = await captureDeletionError(
      deleteChannel(TEST_DATABASE_URL, { channelId: channel.id, actorUserId: randomUUID() }),
    );

    expect(error.code).toBe('invalid');
    expect(await channelRow(channel.id)).toMatchObject({ id: channel.id });
    expect(await query('SELECT id, status FROM routines WHERE id = $1', [routineId])).toEqual([
      { id: routineId, status: 'published' },
    ]);
    expect(await deletionEventsFor(channel.youtubeChannelId)).toEqual([]);
  });

  it('rejects a disabled admin actor and leaves the channel and routines unchanged', async () => {
    const channel = await createChannelFixture();
    const routineId = await insertRoutine(channel.id, {
      videoId: uniqueVideoId(),
      title: `Disabled Admin ${uniqueToken()}`,
      status: 'published',
    });

    const error = await captureDeletionError(
      deleteChannel(TEST_DATABASE_URL, {
        channelId: channel.id,
        actorUserId: await disabledAdminId(),
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await channelRow(channel.id)).toMatchObject({ id: channel.id });
    expect(await query('SELECT id, status FROM routines WHERE id = $1', [routineId])).toEqual([
      { id: routineId, status: 'published' },
    ]);
    expect(await deletionEventsFor(channel.youtubeChannelId)).toEqual([]);
  });
});

describe('channel deletion public reads', () => {
  it('shows the complete pre-delete catalog before commit and the complete post-delete catalog afterwards', async () => {
    const actorUserId = await seededAdminId();
    const channel = await createChannelFixture();
    const token = uniqueToken();
    const title = `Public Deletion ${token}`;
    const routineId = await insertRoutine(channel.id, {
      videoId: uniqueVideoId(),
      title,
      status: 'published',
      generalDaily: true,
    });
    await attachRoutineTag(routineId, 'body_focus', 'core');
    const catalog = getCatalogService(TEST_DATABASE_URL);
    const preferences: VisitorPreferences = { ...SAFE_PREFERENCES, channel: [channel.id] };

    expect((await catalog.getPublishedRoutine(routineId))?.tags).toHaveLength(1);
    expect((await catalog.searchPublishedRoutines(token)).totalCount).toBe(1);
    expect(
      (await selectDailyRoutine(TEST_DATABASE_URL, { preferences, date: '2026-12-10' })).routine,
    ).toMatchObject({ id: routineId });

    const pausePool = new Pool({ connectionString: TEST_DATABASE_URL });
    const pauseClient = await pausePool.connect();
    await pauseClient.query('SELECT pg_advisory_lock($1)', [deletionPauseLockKey]);
    const pauseToken = uniqueToken();
    const sequenceName = `channel_deletion_pause_${pauseToken}`;
    const functionName = `channel_deletion_pause_fn_${pauseToken}`;
    const triggerName = `channel_deletion_pause_trigger_${pauseToken}`;
    await query(`CREATE SEQUENCE ${sequenceName} START 1`);
    await query(
      `CREATE FUNCTION ${functionName}() RETURNS trigger LANGUAGE plpgsql AS $$
         BEGIN
           PERFORM nextval('${sequenceName}');
           PERFORM pg_advisory_xact_lock(${deletionPauseLockKey});
           RETURN OLD;
         END
       $$`,
    );
    await query(
      `CREATE TRIGGER ${triggerName} BEFORE DELETE ON channels FOR EACH ROW
       WHEN (OLD.id = '${channel.id}'::uuid) EXECUTE FUNCTION ${functionName}()`,
    );
    let deletion: Promise<DeleteChannelResult> | undefined;
    try {
      deletion = deleteChannel(TEST_DATABASE_URL, { channelId: channel.id, actorUserId });
      void deletion.catch(() => undefined);
      await waitForDeletionPause(deletion, sequenceName);

      const duringRoutine = await catalog.getPublishedRoutine(routineId);
      expect(duringRoutine).toMatchObject({ id: routineId, title });
      expect(duringRoutine?.tags).toHaveLength(1);
      const duringSearch = await catalog.searchPublishedRoutines(token);
      expect(duringSearch.totalCount).toBe(1);
      expect(duringSearch.routines.map((routine) => routine.id)).toEqual([routineId]);
      const duringDaily = await selectDailyRoutine(TEST_DATABASE_URL, {
        preferences,
        date: '2026-12-10',
      });
      expect(duringDaily.status).toBe('selected');
      expect(duringDaily.routine).toMatchObject({ id: routineId });

      await pauseClient.query('SELECT pg_advisory_unlock($1)', [deletionPauseLockKey]);
      expect((await deletion).status).toBe('deleted');
    } finally {
      await pauseClient.query('SELECT pg_advisory_unlock($1)', [deletionPauseLockKey]);
      if (deletion) {
        await deletion.catch(() => undefined);
      }
      await query(`DROP TRIGGER IF EXISTS ${triggerName} ON channels`);
      await query(`DROP FUNCTION IF EXISTS ${functionName}()`);
      await query(`DROP SEQUENCE IF EXISTS ${sequenceName}`);
      pauseClient.release();
      await pausePool.end();
    }

    expect(await catalog.getPublishedRoutine(routineId)).toBeNull();
    expect((await catalog.searchPublishedRoutines(token)).totalCount).toBe(0);
    expect((await catalog.listChannelOptions()).some((option) => option.id === channel.id)).toBe(
      false,
    );
    const afterDaily = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences,
      date: '2026-12-10',
    });
    expect(afterDaily).toMatchObject({ status: 'no_match', routine: null, candidates: [] });
    let pageError: unknown;
    try {
      await loadRoutinePage(catalog, routineId);
    } catch (error) {
      pageError = error;
    }
    expect(pageError).toMatchObject({ status: 404 });
    expect(JSON.stringify(pageError)).not.toContain(title);
  });

  it('re-adds the same canonical channel id as a new channel whose routines arrive as fresh drafts on the next sync', async () => {
    const actorUserId = await seededAdminId();
    const original = await createChannelFixture();
    const reusedVideoId = uniqueVideoId();
    const originalRoutineId = await insertRoutine(original.id, {
      videoId: reusedVideoId,
      title: `Original Import ${uniqueToken()}`,
      status: 'published',
      version: 4,
    });

    await deleteChannel(TEST_DATABASE_URL, { channelId: original.id, actorUserId });
    const readded = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: original.youtubeChannelId,
      displayName: `Re-added ${uniqueToken()}`,
      enabled: true,
      actorUserId,
      method: 'manual',
    });
    createdChannelIds.add(readded.id);

    expect(readded.id).not.toBe(original.id);
    expect(await query('SELECT id FROM routines WHERE channel_id = $1', [readded.id])).toEqual([]);
    expect(await query('SELECT id FROM routines WHERE id = $1', [originalRoutineId])).toEqual([]);

    const freshVideoId = uniqueVideoId();
    const sync = await runSync({
      databaseUrl: TEST_DATABASE_URL,
      client: createYoutubeClient(original.youtubeChannelId, [
        { videoId: reusedVideoId, title: `Fresh Reused ${uniqueToken()}` },
        { videoId: freshVideoId, title: `Fresh New ${uniqueToken()}` },
      ]),
    });
    for (const run of syncRuns(sync)) {
      createdRunIds.add(run.runId);
    }

    const imported = await query(
      'SELECT id, youtube_video_id, status, version FROM routines WHERE channel_id = $1 ORDER BY youtube_video_id',
      [readded.id],
    );
    expect(imported).toHaveLength(2);
    expect(imported.map((routine) => routine.youtube_video_id)).toEqual(
      [reusedVideoId, freshVideoId].sort(),
    );
    expect(imported.map((routine) => routine.id)).not.toContain(originalRoutineId);
    expect(imported.every((routine) => routine.status === 'draft' && routine.version === 1)).toBe(
      true,
    );
  });
});
