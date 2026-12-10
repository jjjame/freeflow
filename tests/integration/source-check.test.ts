import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { HIPS_TAG } from '../../src/lib/catalog-fixture';
import { getCatalogService } from '../../src/lib/server/catalog';
import { loadRoutinePage } from '../../src/lib/server/catalog-page';
import { createAdminAccount, setAdminDisabled } from '../../src/lib/server/admin';
import { registerChannel } from '../../src/lib/server/channels';
import {
  SourceCheckError,
  checkRoutineSource,
  countSourceStatuses,
} from '../../src/lib/server/source-check';
import {
  YoutubeRequestError,
  type YoutubeClient,
  type YoutubeVideo,
} from '../../src/lib/server/youtube';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const pool = new Pool({ connectionString: TEST_DATABASE_URL });
const actorPassword = 'freeflow-source-check-actor-password';
const createdRoutineIds = new Set<string>();
const createdChannelIds = new Set<string>();
const createdUserIds = new Set<string>();

interface InsertedRoutine {
  id: string;
  videoId: string;
  title: string;
  token: string;
}

interface RoutineRow {
  title: string;
  source_title: string;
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

async function createFreshActor(): Promise<{ id: string; email: string }> {
  const email = `source-check-actor-${randomUUID()}@freeflow.test`;
  const account = await createAdminAccount(TEST_DATABASE_URL, { email, password: actorPassword });
  createdUserIds.add(account.id);
  return { id: account.id, email };
}

async function createChannel() {
  const channel = await registerChannel(TEST_DATABASE_URL, {
    youtubeChannelId: `UC${randomUUID().replaceAll('-', '').slice(0, 22)}`,
    displayName: `Source Check Channel ${randomUUID()}`,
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
  videoId?: string;
}): Promise<InsertedRoutine> {
  const id = randomUUID();
  const token = uniqueToken();
  const videoId = input.videoId ?? uniqueVideoId();
  const title = `Source Lifecycle ${token}`;
  await query(
    `INSERT INTO routines (
       id, youtube_video_id, channel_id, title, source_title, source_description,
       duration_seconds, status, source_status, classification
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'clear')`,
    [
      id,
      videoId,
      input.channelId,
      title,
      `Source Title ${token}`,
      `Source Description ${token}`,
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
    `SELECT title, source_title, duration_seconds, status, source_status, classification, version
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

async function routineAuditEvents(
  routineId: string,
): Promise<Array<{ action: string; actor_user_id: string; metadata: Record<string, unknown> }>> {
  return (await query(
    `SELECT action, actor_user_id, metadata
       FROM audit_events
      WHERE metadata->>'routineId' = $1
      ORDER BY created_at ASC, ctid ASC`,
    [routineId],
  )) as Array<{ action: string; actor_user_id: string; metadata: Record<string, unknown> }>;
}

function sourceVideo(videoId: string, overrides: Partial<YoutubeVideo> = {}): YoutubeVideo {
  return {
    videoId,
    channelId: 'UC-source-check',
    title: 'Source Check Video',
    description: 'Source Check Description',
    duration: 'PT10M',
    liveBroadcastContent: 'none',
    uploadStatus: 'processed',
    privacyStatus: 'public',
    embeddable: true,
    ...overrides,
  };
}

function clientReturning(videos: YoutubeVideo[]): YoutubeClient {
  return {
    async resolveUploadsPlaylistId() {
      return 'UU-source-check';
    },
    async listUploads() {
      return { items: [], nextPageToken: null };
    },
    async getVideos(videoIds) {
      return videos.filter(
        (video) => video.videoId !== undefined && videoIds.includes(video.videoId),
      );
    },
  };
}

function failingClient(): YoutubeClient {
  return {
    async resolveUploadsPlaylistId() {
      return 'UU-source-check';
    },
    async listUploads() {
      return { items: [], nextPageToken: null };
    },
    async getVideos() {
      throw new YoutubeRequestError();
    },
  };
}

async function captureSourceCheckError(operation: Promise<unknown>): Promise<SourceCheckError> {
  try {
    await operation;
  } catch (error) {
    expect(error).toBeInstanceOf(SourceCheckError);
    return error as SourceCheckError;
  }
  throw new Error('Expected the source check to fail');
}

afterAll(async () => {
  const routineIds = [...createdRoutineIds];
  const channelIds = [...createdChannelIds];
  const userIds = [...createdUserIds];
  await query('DELETE FROM routine_tags WHERE routine_id = ANY($1::uuid[])', [routineIds]);
  await query('DELETE FROM audit_events WHERE actor_user_id = ANY($1::text[])', [userIds]);
  await query("DELETE FROM audit_events WHERE metadata->>'routineId' = ANY($1::text[])", [
    routineIds,
  ]);
  await query('DELETE FROM routines WHERE id = ANY($1::uuid[])', [routineIds]);
  await query('DELETE FROM channel_default_tags WHERE channel_id = ANY($1::uuid[])', [channelIds]);
  await query('DELETE FROM channels WHERE id = ANY($1::uuid[])', [channelIds]);
  await query('DELETE FROM sessions WHERE user_id = ANY($1::text[])', [userIds]);
  await query('DELETE FROM accounts WHERE user_id = ANY($1::text[])', [userIds]);
  await query('DELETE FROM admin_profiles WHERE user_id = ANY($1::text[])', [userIds]);
  await query('DELETE FROM users WHERE id = ANY($1::text[])', [userIds]);
  await pool.end();
});

describe('manual source checks', () => {
  it('withdraws a published routine and audits the previous and new source status', async () => {
    const channel = await createChannel();
    const routine = await insertRoutine({
      channelId: channel.id,
      status: 'published',
      sourceStatus: 'available',
    });
    const actor = await createFreshActor();
    const before = await readRoutine(routine.id);
    const tagsBefore = await routineTagIds(routine.id);

    const result = await checkRoutineSource({
      databaseUrl: TEST_DATABASE_URL,
      routineId: routine.id,
      client: clientReturning([sourceVideo(routine.videoId, { privacyStatus: 'private' })]),
      actorUserId: actor.id,
    });

    expect(result).toEqual({
      routineId: routine.id,
      previousSourceStatus: 'available',
      sourceStatus: 'unavailable',
      outcome: 'unavailable',
    });
    const after = await readRoutine(routine.id);
    expect(after).toMatchObject({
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
    const events = await routineAuditEvents(routine.id);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: 'routine.source.checked',
      actor_user_id: actor.id,
      metadata: {
        routineId: routine.id,
        previousSourceStatus: 'available',
        sourceStatus: 'unavailable',
      },
    });
  });

  it('restores a published routine without a new publication or publication audit', async () => {
    const channel = await createChannel();
    const routine = await insertRoutine({
      channelId: channel.id,
      status: 'published',
      sourceStatus: 'unavailable',
    });
    const actor = await createFreshActor();
    const before = await readRoutine(routine.id);

    const result = await checkRoutineSource({
      databaseUrl: TEST_DATABASE_URL,
      routineId: routine.id,
      client: clientReturning([sourceVideo(routine.videoId)]),
      actorUserId: actor.id,
    });

    expect(result).toEqual({
      routineId: routine.id,
      previousSourceStatus: 'unavailable',
      sourceStatus: 'available',
      outcome: 'available',
    });
    const after = await readRoutine(routine.id);
    expect(after).toMatchObject({
      status: 'published',
      source_status: 'available',
      version: before?.version,
      title: before?.title,
    });
    const catalog = getCatalogService(TEST_DATABASE_URL);
    expect((await catalog.searchPublishedRoutines(routine.token)).totalCount).toBe(1);
    const events = await routineAuditEvents(routine.id);
    expect(events.map((event) => event.action)).toEqual(['routine.source.checked']);
    expect(events.map((event) => event.action)).not.toContain('routine.published');
  });

  it.each(['draft', 'unpublished'] as const)(
    'keeps a %s routine out of public discovery while updating its source status',
    async (status) => {
      const channel = await createChannel();
      const routine = await insertRoutine({
        channelId: channel.id,
        status,
        sourceStatus: 'available',
      });
      const before = await readRoutine(routine.id);

      const result = await checkRoutineSource({
        databaseUrl: TEST_DATABASE_URL,
        routineId: routine.id,
        client: clientReturning([sourceVideo(routine.videoId, { embeddable: false })]),
      });

      expect(result).toMatchObject({
        previousSourceStatus: 'available',
        sourceStatus: 'unavailable',
        outcome: 'unavailable',
      });
      expect(await readRoutine(routine.id)).toMatchObject({
        status,
        source_status: 'unavailable',
        version: before?.version,
      });
      const catalog = getCatalogService(TEST_DATABASE_URL);
      expect((await catalog.searchPublishedRoutines(routine.token)).totalCount).toBe(0);
      expect(await catalog.getPublishedRoutine(routine.id)).toBeNull();
    },
  );

  it('denies a disabled administrator without changing the routine or writing an audit event', async () => {
    const channel = await createChannel();
    const routine = await insertRoutine({
      channelId: channel.id,
      status: 'published',
      sourceStatus: 'available',
    });
    const actor = await createFreshActor();
    await setAdminDisabled(TEST_DATABASE_URL, actor.email, true);
    const before = await readRoutine(routine.id);

    const error = await captureSourceCheckError(
      checkRoutineSource({
        databaseUrl: TEST_DATABASE_URL,
        routineId: routine.id,
        client: clientReturning([sourceVideo(routine.videoId, { privacyStatus: 'private' })]),
        actorUserId: actor.id,
      }),
    );

    expect(error.code).toBe('forbidden');
    expect(await readRoutine(routine.id)).toEqual(before);
    expect(await routineAuditEvents(routine.id)).toEqual([]);
  });

  it('denies an unknown administrator without changing the routine or writing an audit event', async () => {
    const channel = await createChannel();
    const routine = await insertRoutine({
      channelId: channel.id,
      status: 'published',
      sourceStatus: 'available',
    });
    const before = await readRoutine(routine.id);

    const error = await captureSourceCheckError(
      checkRoutineSource({
        databaseUrl: TEST_DATABASE_URL,
        routineId: routine.id,
        client: clientReturning([sourceVideo(routine.videoId, { privacyStatus: 'private' })]),
        actorUserId: randomUUID(),
      }),
    );

    expect(error.code).toBe('forbidden');
    expect(await readRoutine(routine.id)).toEqual(before);
    expect(await routineAuditEvents(routine.id)).toEqual([]);
  });

  it('reports a request failure without changing the previous source status', async () => {
    const channel = await createChannel();
    const routine = await insertRoutine({
      channelId: channel.id,
      status: 'published',
      sourceStatus: 'available',
    });
    const before = await readRoutine(routine.id);

    const result = await checkRoutineSource({
      databaseUrl: TEST_DATABASE_URL,
      routineId: routine.id,
      client: failingClient(),
    });

    expect(result).toEqual({
      routineId: routine.id,
      previousSourceStatus: 'available',
      sourceStatus: 'available',
      outcome: 'unknown',
      failure: 'request_failed',
    });
    expect(await readRoutine(routine.id)).toEqual(before);
  });

  it('reports malformed status fields without changing the previous source status', async () => {
    const channel = await createChannel();
    const routine = await insertRoutine({
      channelId: channel.id,
      status: 'published',
      sourceStatus: 'available',
    });
    const before = await readRoutine(routine.id);

    const result = await checkRoutineSource({
      databaseUrl: TEST_DATABASE_URL,
      routineId: routine.id,
      client: clientReturning([sourceVideo(routine.videoId, { privacyStatus: undefined })]),
    });

    expect(result).toEqual({
      routineId: routine.id,
      previousSourceStatus: 'available',
      sourceStatus: 'available',
      outcome: 'unknown',
      failure: 'invalid_metadata',
    });
    expect(await readRoutine(routine.id)).toEqual(before);
  });

  it('rejects an unknown routine id', async () => {
    const error = await captureSourceCheckError(
      checkRoutineSource({
        databaseUrl: TEST_DATABASE_URL,
        routineId: randomUUID(),
        client: clientReturning([]),
      }),
    );

    expect(error.code).toBe('not_found');
  });
});

describe('source status counts', () => {
  it('counts available and unavailable routines independently of editorial status', async () => {
    const channel = await createChannel();
    const before = await countSourceStatuses(TEST_DATABASE_URL);
    await insertRoutine({ channelId: channel.id, status: 'draft', sourceStatus: 'available' });
    await insertRoutine({
      channelId: channel.id,
      status: 'unpublished',
      sourceStatus: 'unavailable',
    });

    const after = await countSourceStatuses(TEST_DATABASE_URL);

    expect(after).toEqual({ available: before.available + 1, unavailable: before.unavailable + 1 });
  });
});
