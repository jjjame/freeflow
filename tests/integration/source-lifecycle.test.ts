import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HIPS_TAG, REVIEW_SEED_CHANNELS, SEEDED_CHANNELS } from '../../src/lib/catalog-fixture';
import { getCatalogService } from '../../src/lib/server/catalog';
import { loadRoutinePage } from '../../src/lib/server/catalog-page';
import { registerChannel } from '../../src/lib/server/channels';
import { runSync } from '../../src/lib/server/import';
import {
  YoutubeRequestError,
  type YoutubeClient,
  type YoutubeVideo,
} from '../../src/lib/server/youtube';
import { TEST_DATABASE_URL } from '../fixtures/database';
import { runForChannel, syncRuns } from '../fixtures/sync-runs';

const { Pool } = pg;

const pool = new Pool({ connectionString: TEST_DATABASE_URL });
const createdRoutineIds = new Set<string>();
const createdChannelIds = new Set<string>();
const createdRunIds = new Set<string>();
const seededChannels = [...SEEDED_CHANNELS, ...REVIEW_SEED_CHANNELS];

interface InsertedRoutine {
  id: string;
  videoId: string;
  title: string;
  token: string;
}

interface RoutineRow {
  title: string;
  source_title: string;
  source_description: string;
  duration_seconds: number;
  status: string;
  source_status: string;
  classification: string;
  version: number;
}

async function query(text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  const result = await pool.query(text, values);
  return result.rows as Record<string, unknown>[];
}

function uniqueToken(): string {
  return randomUUID().replaceAll('-', '').slice(0, 10);
}

function uniqueVideoId(): string {
  return `v${randomUUID().replaceAll('-', '').slice(0, 10)}`;
}

async function seededAdminId(): Promise<string> {
  const rows = await query('SELECT id FROM users WHERE email = $1', ['admin@freeflow.test']);
  const id = rows[0]?.id;
  if (!id) {
    throw new Error('The seeded admin account is required');
  }
  return String(id);
}

async function createChannel() {
  const channel = await registerChannel(TEST_DATABASE_URL, {
    youtubeChannelId: `UC${randomUUID().replaceAll('-', '').slice(0, 22)}`,
    displayName: `Source Lifecycle Channel ${randomUUID()}`,
    enabled: true,
    actorUserId: await seededAdminId(),
    method: 'manual',
  });
  createdChannelIds.add(channel.id);
  return channel;
}

async function insertRoutine(input: {
  channelId: string;
  status: 'draft' | 'published' | 'unpublished';
  sourceStatus: 'available' | 'unavailable';
}): Promise<InsertedRoutine> {
  const id = randomUUID();
  const token = uniqueToken();
  const videoId = uniqueVideoId();
  const title = `Lifecycle Editorial ${token}`;
  await query(
    `INSERT INTO routines (
       id, youtube_video_id, channel_id, title, source_title, source_description,
       duration_seconds, status, source_status, classification
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'uncertain')`,
    [
      id,
      videoId,
      input.channelId,
      title,
      `Lifecycle Source ${token}`,
      `Lifecycle description ${token}`,
      600,
      input.status,
      input.sourceStatus,
    ],
  );
  await query('INSERT INTO routine_tags (routine_id, tag_id) VALUES ($1, $2)', [id, HIPS_TAG.id]);
  createdRoutineIds.add(id);
  return { id, videoId, title, token };
}

async function readRoutine(routineId: string): Promise<RoutineRow | undefined> {
  const rows = await query(
    `SELECT title, source_title, source_description, duration_seconds, status,
            source_status, classification, version
       FROM routines WHERE id = $1`,
    [routineId],
  );
  return rows[0] as unknown as RoutineRow | undefined;
}

async function routineTagIds(routineId: string): Promise<string[]> {
  const rows = await query(
    'SELECT tag_id FROM routine_tags WHERE routine_id = $1 ORDER BY tag_id',
    [routineId],
  );
  return rows.map((row) => String(row.tag_id));
}

async function routineAuditActions(routineId: string): Promise<string[]> {
  const rows = await query(
    "SELECT action FROM audit_events WHERE metadata->>'routineId' = $1 ORDER BY created_at ASC, ctid ASC",
    [routineId],
  );
  return rows.map((row) => String(row.action));
}

function sourceVideo(videoId: string, overrides: Partial<YoutubeVideo> = {}): YoutubeVideo {
  return {
    videoId,
    channelId: 'UC-source-lifecycle',
    title: `Refreshed Source ${videoId}`,
    description: `Refreshed Description ${videoId}`,
    duration: 'PT10M',
    liveBroadcastContent: 'none',
    uploadStatus: 'processed',
    privacyStatus: 'public',
    embeddable: true,
    ...overrides,
  };
}

function sourceClient(
  channelYoutubeId: string,
  videoId: string,
  video: YoutubeVideo | null,
): YoutubeClient {
  return {
    async resolveUploadsPlaylistId(requestedChannelId) {
      return requestedChannelId === channelYoutubeId
        ? `UU-${channelYoutubeId}`
        : `UU-empty-${requestedChannelId}`;
    },
    async listUploads(playlistId, pageToken) {
      if (playlistId === `UU-${channelYoutubeId}` && pageToken === undefined) {
        return {
          items: [
            {
              playlistItemId: `playlist-${videoId}`,
              videoId,
              channelId: channelYoutubeId,
              title: `Lifecycle Source ${videoId}`,
              description: `Lifecycle description ${videoId}`,
              liveBroadcastContent: 'none',
            },
          ],
          nextPageToken: null,
        };
      }
      return { items: [], nextPageToken: null };
    },
    async getVideos(videoIds) {
      return video !== null && videoIds.includes(videoId)
        ? [{ ...video, channelId: channelYoutubeId }]
        : [];
    },
  };
}

async function syncWith(client: YoutubeClient) {
  const result = await runSync({
    databaseUrl: TEST_DATABASE_URL,
    client,
    retryDelayMs: 0,
  });
  for (const run of syncRuns(result)) {
    createdRunIds.add(run.runId);
  }
  return result;
}

beforeAll(async () => {
  await query('UPDATE channels SET enabled = false WHERE id = ANY($1::uuid[])', [
    seededChannels.map((channel) => channel.id),
  ]);
});

afterAll(async () => {
  const routineIds = [...createdRoutineIds];
  const channelIds = [...createdChannelIds];
  const runIds = [...createdRunIds];
  await query('DELETE FROM routine_tags WHERE routine_id = ANY($1::uuid[])', [routineIds]);
  await query("DELETE FROM audit_events WHERE metadata->>'routineId' = ANY($1::text[])", [
    routineIds,
  ]);
  await query('DELETE FROM routines WHERE id = ANY($1::uuid[])', [routineIds]);
  await query('DELETE FROM channel_default_tags WHERE channel_id = ANY($1::uuid[])', [channelIds]);
  await query('DELETE FROM channels WHERE id = ANY($1::uuid[])', [channelIds]);
  await query('DELETE FROM import_issues WHERE run_id = ANY($1::uuid[])', [runIds]);
  await query('DELETE FROM import_runs WHERE id = ANY($1::uuid[])', [runIds]);
  for (const channel of seededChannels) {
    await query('UPDATE channels SET enabled = $2 WHERE id = $1', [
      channel.id,
      channel.enabled ?? true,
    ]);
  }
  await pool.end();
});

describe('sync source lifecycle', () => {
  it('withdraws a published available routine while preserving editorial state', async () => {
    const channel = await createChannel();
    const routine = await insertRoutine({
      channelId: channel.id,
      status: 'published',
      sourceStatus: 'available',
    });
    const before = await readRoutine(routine.id);
    const tagsBefore = await routineTagIds(routine.id);

    const result = await syncWith(
      sourceClient(
        channel.youtubeChannelId,
        routine.videoId,
        sourceVideo(routine.videoId, { privacyStatus: 'private' }),
      ),
    );

    expect(result.status).toBe('completed');
    expect(await readRoutine(routine.id)).toMatchObject({
      title: before?.title,
      source_title: before?.source_title,
      duration_seconds: before?.duration_seconds,
      status: 'published',
      source_status: 'unavailable',
      version: before?.version,
    });
    expect(await routineTagIds(routine.id)).toEqual(tagsBefore);
    const catalog = getCatalogService(TEST_DATABASE_URL);
    expect((await catalog.searchPublishedRoutines(routine.token)).totalCount).toBe(0);
    expect((await catalog.getPublishedRoutine(routine.id))?.sourceStatus).toBe('unavailable');
    expect((await loadRoutinePage(catalog, routine.id)).routine.sourceStatus).toBe('unavailable');
  });

  it('restores a published unavailable routine and refreshes only source-owned fields', async () => {
    const channel = await createChannel();
    const routine = await insertRoutine({
      channelId: channel.id,
      status: 'published',
      sourceStatus: 'unavailable',
    });
    const before = await readRoutine(routine.id);
    const tagsBefore = await routineTagIds(routine.id);
    const refreshed = sourceVideo(routine.videoId, {
      title: 'Restored Mobility Flow',
      description: 'Restored Mobility Flow description',
      duration: 'PT11M',
    });

    const result = await syncWith(
      sourceClient(channel.youtubeChannelId, routine.videoId, refreshed),
    );

    expect(result.status).toBe('completed');
    expect(await readRoutine(routine.id)).toMatchObject({
      title: before?.title,
      source_title: 'Restored Mobility Flow',
      source_description: 'Restored Mobility Flow description',
      duration_seconds: 660,
      classification: 'clear',
      status: 'published',
      source_status: 'available',
      version: before?.version,
    });
    expect(await routineTagIds(routine.id)).toEqual(tagsBefore);
    const catalog = getCatalogService(TEST_DATABASE_URL);
    expect((await catalog.searchPublishedRoutines(routine.token)).totalCount).toBe(1);
    expect((await catalog.getPublishedRoutine(routine.id))?.sourceStatus).toBe('available');
    expect(await routineAuditActions(routine.id)).not.toContain('routine.published');
  });

  it.each(['draft', 'unpublished'] as const)(
    'updates the source status of a %s routine without changing editorial status or version',
    async (status) => {
      const channel = await createChannel();
      const routine = await insertRoutine({
        channelId: channel.id,
        status,
        sourceStatus: 'available',
      });
      const before = await readRoutine(routine.id);

      const result = await syncWith(
        sourceClient(
          channel.youtubeChannelId,
          routine.videoId,
          sourceVideo(routine.videoId, { embeddable: false }),
        ),
      );

      expect(result.status).toBe('completed');
      expect(await readRoutine(routine.id)).toMatchObject({
        status,
        source_status: 'unavailable',
        version: before?.version,
        title: before?.title,
      });
      const catalog = getCatalogService(TEST_DATABASE_URL);
      expect((await catalog.searchPublishedRoutines(routine.token)).totalCount).toBe(0);
      expect(await catalog.getPublishedRoutine(routine.id)).toBeNull();
    },
  );

  it('skips a disabled channel without changing its routine or public visibility', async () => {
    const channel = await createChannel();
    await query('UPDATE channels SET enabled = false WHERE id = $1', [channel.id]);
    const routine = await insertRoutine({
      channelId: channel.id,
      status: 'unpublished',
      sourceStatus: 'available',
    });
    const before = await readRoutine(routine.id);
    let disabledChannelCalls = 0;
    const base = sourceClient(
      channel.youtubeChannelId,
      routine.videoId,
      sourceVideo(routine.videoId, { privacyStatus: 'private' }),
    );
    const client: YoutubeClient = {
      ...base,
      async resolveUploadsPlaylistId(channelId) {
        if (channelId === channel.youtubeChannelId) {
          disabledChannelCalls += 1;
        }
        return base.resolveUploadsPlaylistId(channelId);
      },
      async listUploads(playlistId, pageToken) {
        if (playlistId === `UU-${channel.youtubeChannelId}`) {
          disabledChannelCalls += 1;
        }
        return base.listUploads(playlistId, pageToken);
      },
    };

    const result = await syncWith(client);

    expect(result.status).toBe('completed');
    expect(disabledChannelCalls).toBe(0);
    expect(await readRoutine(routine.id)).toEqual(before);
    const catalog = getCatalogService(TEST_DATABASE_URL);
    expect((await catalog.searchPublishedRoutines(routine.token)).totalCount).toBe(0);
    expect(await catalog.getPublishedRoutine(routine.id)).toBeNull();
  });

  it('leaves every prior source status unchanged when a channel refresh fails', async () => {
    const channel = await createChannel();
    const routine = await insertRoutine({
      channelId: channel.id,
      status: 'published',
      sourceStatus: 'available',
    });
    const before = await readRoutine(routine.id);
    const base = sourceClient(
      channel.youtubeChannelId,
      routine.videoId,
      sourceVideo(routine.videoId),
    );
    const client: YoutubeClient = {
      ...base,
      async listUploads(playlistId, pageToken) {
        if (playlistId === `UU-${channel.youtubeChannelId}`) {
          throw new YoutubeRequestError();
        }
        return base.listUploads(playlistId, pageToken);
      },
    };

    const result = await syncWith(client);

    expect(result.status).toBe('failed');
    expect(await readRoutine(routine.id)).toEqual(before);
    const catalog = getCatalogService(TEST_DATABASE_URL);
    expect((await catalog.searchPublishedRoutines(routine.token)).totalCount).toBe(1);
    const issues = await query(
      'SELECT source_item_id, reason_code FROM import_issues WHERE run_id = $1',
      [runForChannel(result, channel.id).runId],
    );
    expect(issues).toContainEqual({
      source_item_id: channel.youtubeChannelId,
      reason_code: 'request_failed',
    });
  });

  it('withdraws a routine when its upload video is omitted from the video response', async () => {
    const channel = await createChannel();
    const routine = await insertRoutine({
      channelId: channel.id,
      status: 'published',
      sourceStatus: 'available',
    });
    const before = await readRoutine(routine.id);
    const tagsBefore = await routineTagIds(routine.id);

    const result = await syncWith(sourceClient(channel.youtubeChannelId, routine.videoId, null));

    expect(result.status).toBe('completed');
    expect(await readRoutine(routine.id)).toMatchObject({
      title: before?.title,
      source_title: before?.source_title,
      duration_seconds: before?.duration_seconds,
      status: 'published',
      source_status: 'unavailable',
      version: before?.version,
    });
    expect(await routineTagIds(routine.id)).toEqual(tagsBefore);
    const catalog = getCatalogService(TEST_DATABASE_URL);
    expect((await catalog.searchPublishedRoutines(routine.token)).totalCount).toBe(0);
    expect((await catalog.listPublishedRoutines()).map(({ id }) => id)).not.toContain(routine.id);
    expect((await catalog.getPublishedRoutine(routine.id))?.sourceStatus).toBe('unavailable');
    expect((await loadRoutinePage(catalog, routine.id)).routine.sourceStatus).toBe('unavailable');
  });

  it('withdraws a stored routine whose video is missing from the uploads listing', async () => {
    const channel = await createChannel();
    const routine = await insertRoutine({
      channelId: channel.id,
      status: 'published',
      sourceStatus: 'available',
    });
    const before = await readRoutine(routine.id);
    const tagsBefore = await routineTagIds(routine.id);
    const unrelatedVideoId = uniqueVideoId();
    const result = await syncWith(sourceClient(channel.youtubeChannelId, unrelatedVideoId, null));

    expect(result.status).toBe('completed');
    expect(await readRoutine(routine.id)).toMatchObject({
      title: before?.title,
      source_title: before?.source_title,
      duration_seconds: before?.duration_seconds,
      status: 'published',
      source_status: 'unavailable',
      version: before?.version,
    });
    expect(await routineTagIds(routine.id)).toEqual(tagsBefore);
    const catalog = getCatalogService(TEST_DATABASE_URL);
    expect((await catalog.searchPublishedRoutines(routine.token)).totalCount).toBe(0);
    expect((await catalog.listPublishedRoutines()).map(({ id }) => id)).not.toContain(routine.id);
    expect((await catalog.getPublishedRoutine(routine.id))?.sourceStatus).toBe('unavailable');
    expect((await loadRoutinePage(catalog, routine.id)).routine.sourceStatus).toBe('unavailable');
    const issues = await query(
      'SELECT source_item_id, reason_code FROM import_issues WHERE run_id = $1',
      [runForChannel(result, channel.id).runId],
    );
    expect(issues.filter(({ reason_code }) => reason_code === 'request_failed')).toEqual([]);
  });

  it('withdraws a stored routine when a successful uploads listing is empty', async () => {
    const channel = await createChannel();
    const routine = await insertRoutine({
      channelId: channel.id,
      status: 'published',
      sourceStatus: 'available',
    });
    const before = await readRoutine(routine.id);
    const tagsBefore = await routineTagIds(routine.id);
    const base = sourceClient(channel.youtubeChannelId, routine.videoId, null);
    const client: YoutubeClient = {
      ...base,
      async listUploads(playlistId, pageToken) {
        if (playlistId === `UU-${channel.youtubeChannelId}`) {
          return { items: [], nextPageToken: null };
        }
        return base.listUploads(playlistId, pageToken);
      },
    };

    const result = await syncWith(client);

    expect(result.status).toBe('completed');
    expect(await readRoutine(routine.id)).toMatchObject({
      title: before?.title,
      source_title: before?.source_title,
      duration_seconds: before?.duration_seconds,
      status: 'published',
      source_status: 'unavailable',
      version: before?.version,
    });
    expect(await routineTagIds(routine.id)).toEqual(tagsBefore);
    const catalog = getCatalogService(TEST_DATABASE_URL);
    expect((await catalog.searchPublishedRoutines(routine.token)).totalCount).toBe(0);
    expect((await catalog.listPublishedRoutines()).map(({ id }) => id)).not.toContain(routine.id);
    expect((await catalog.getPublishedRoutine(routine.id))?.sourceStatus).toBe('unavailable');
    expect((await loadRoutinePage(catalog, routine.id)).routine.sourceStatus).toBe('unavailable');
    const issues = await query(
      'SELECT source_item_id, reason_code FROM import_issues WHERE run_id = $1',
      [runForChannel(result, channel.id).runId],
    );
    expect(issues.filter(({ reason_code }) => reason_code === 'request_failed')).toEqual([]);
  });

  it('leaves source status unchanged when a video has missing status fields', async () => {
    const channel = await createChannel();
    const routine = await insertRoutine({
      channelId: channel.id,
      status: 'published',
      sourceStatus: 'available',
    });
    const before = await readRoutine(routine.id);
    const candidate = {
      ...sourceVideo('placeholder', { privacyStatus: undefined }),
      videoId: routine.videoId,
      channelId: channel.youtubeChannelId,
    };

    const result = await syncWith(
      sourceClient(channel.youtubeChannelId, routine.videoId, candidate),
    );

    expect(result.status).toBe('completed');
    expect(await readRoutine(routine.id)).toEqual(before);
    const catalog = getCatalogService(TEST_DATABASE_URL);
    expect((await catalog.searchPublishedRoutines(routine.token)).totalCount).toBe(1);
    const issues = await query(
      'SELECT source_item_id, reason_code FROM import_issues WHERE run_id = $1',
      [runForChannel(result, channel.id).runId],
    );
    expect(issues).toContainEqual({
      source_item_id: routine.videoId,
      reason_code: 'source_not_public',
    });
  });
});
