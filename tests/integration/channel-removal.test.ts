import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REVIEW_SEED_CHANNELS, SEEDED_CHANNELS } from '../../src/lib/catalog-fixture';
import { createAdminAccount } from '../../src/lib/server/admin';
import { getCatalogService } from '../../src/lib/server/catalog';
import { loadRoutinePage } from '../../src/lib/server/catalog-page';
import {
  ChannelError,
  listChannels,
  registerChannel,
  setChannelEnabled,
} from '../../src/lib/server/channels';
import { runSync } from '../../src/lib/server/import';
import type { YoutubeClient } from '../../src/lib/server/youtube';
import { TEST_DATABASE_URL } from '../fixtures/database';
import { runForChannel, syncRuns } from '../fixtures/sync-runs';
import {
  asUploadsPage,
  asYoutubeVideos,
  recordedPlaylistItem,
  recordedVideo,
  type RecordedUpload,
} from '../fixtures/youtube';

const { Pool } = pg;

const pool = new Pool({ connectionString: TEST_DATABASE_URL });
const actorPassword = 'freeflow-channel-removal-actor-password';
const createdChannelIds = new Set<string>();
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
  version?: number;
}

interface UploadFixture {
  videoId: string;
  title: string;
  duration?: string;
}

interface ChannelAuditMetadata {
  channelId: string;
  youtubeChannelId: string;
  enabled: boolean;
  previousEnabled: boolean;
  unpublishedRoutines: number;
}

async function query(text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  const result = await pool.query(text, values);
  return result.rows as Record<string, unknown>[];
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

async function createFreshActor(): Promise<{ id: string; password: string }> {
  const account = await createAdminAccount(TEST_DATABASE_URL, {
    email: `channel-removal-actor-${randomUUID()}@freeflow.test`,
    password: actorPassword,
  });
  return { id: account.id, password: actorPassword };
}

async function createChannelFixture(): Promise<ChannelFixture> {
  const channel = await registerChannel(TEST_DATABASE_URL, {
    youtubeChannelId: uniqueYoutubeChannelId(),
    displayName: `Channel Removal ${uniqueToken()}`,
    enabled: true,
    actorUserId: await seededAdminId(),
    method: 'manual',
  });
  createdChannelIds.add(channel.id);
  return {
    id: channel.id,
    youtubeChannelId: channel.youtubeChannelId,
    displayName: channel.displayName,
  };
}

async function insertRoutine(channelId: string, routine: RoutineFixture): Promise<string> {
  const rows = await query(
    `INSERT INTO routines (
       youtube_video_id, channel_id, title, source_title, source_description,
       duration_seconds, status, source_status, classification, version
     ) VALUES ($1, $2, $3, $3, '', 600, $4, 'available', 'clear', $5)
     RETURNING id`,
    [
      routine.videoId,
      channelId,
      routine.title,
      routine.status ?? 'published',
      routine.version ?? 1,
    ],
  );
  return String(rows[0]?.id);
}

async function readRoutine(videoId: string): Promise<Record<string, unknown> | undefined> {
  const rows = await query(
    `SELECT id, youtube_video_id, channel_id, title, status, version
       FROM routines WHERE youtube_video_id = $1`,
    [videoId],
  );
  return rows[0];
}

async function currentUpdatedAt(channelId: string): Promise<string> {
  const rows = await query('SELECT updated_at FROM channels WHERE id = $1', [channelId]);
  const value = rows[0]?.updated_at;
  if (!value) {
    throw new Error('The channel updated_at token is required');
  }
  return new Date(value as string | Date).toISOString();
}

async function auditCountForActor(actorUserId: string, action: string): Promise<number> {
  const rows = await query(
    'SELECT count(*)::int AS count FROM audit_events WHERE actor_user_id = $1 AND action = $2',
    [actorUserId, action],
  );
  return Number(rows[0]?.count);
}

async function auditCountForChannel(channelId: string): Promise<number> {
  const rows = await query(
    `SELECT count(*)::int AS count
       FROM audit_events
      WHERE metadata->>'channelId' = $1
        AND action IN ('channel.disabled', 'channel.enabled')`,
    [channelId],
  );
  return Number(rows[0]?.count);
}

async function issuesForRun(runId: string): Promise<Record<string, unknown>[]> {
  return query(
    'SELECT source_item_id, reason_code FROM import_issues WHERE run_id = $1 ORDER BY source_item_id',
    [runId],
  );
}

async function captureChannelError(operation: Promise<unknown>): Promise<ChannelError> {
  try {
    await operation;
  } catch (error) {
    expect(error).toBeInstanceOf(ChannelError);
    return error as ChannelError;
  }
  throw new Error('Expected the channel operation to fail');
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

beforeAll(async () => {
  await query('UPDATE channels SET enabled = false WHERE id = ANY($1::uuid[])', [
    seededChannels.map((channel) => channel.id),
  ]);
});

afterAll(async () => {
  const channelIds = [...createdChannelIds];
  const runIds = [...createdRunIds];
  await query(
    `DELETE FROM routine_tags
      WHERE routine_id IN (SELECT id FROM routines WHERE channel_id = ANY($1::uuid[]))`,
    [channelIds],
  );
  await query('DELETE FROM routines WHERE channel_id = ANY($1::uuid[])', [channelIds]);
  await query('DELETE FROM channel_default_tags WHERE channel_id = ANY($1::uuid[])', [channelIds]);
  await query("DELETE FROM audit_events WHERE metadata->>'channelId' = ANY($1::text[])", [
    channelIds,
  ]);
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

describe('channel enabled state', () => {
  it('adds a required enabled column that defaults an existing channel to enabled', async () => {
    const youtubeChannelId = uniqueYoutubeChannelId();
    const inserted = await query(
      'INSERT INTO channels (youtube_channel_id, display_name) VALUES ($1, $2) RETURNING id',
      [youtubeChannelId, `Existing Channel ${uniqueToken()}`],
    );
    const channelId = String(inserted[0]?.id);
    createdChannelIds.add(channelId);

    const columns = await query(
      `SELECT data_type, is_nullable, column_default
         FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'channels'
          AND column_name = 'enabled'`,
    );

    expect(columns).toEqual([{ data_type: 'boolean', is_nullable: 'NO', column_default: 'true' }]);
    expect(await query('SELECT enabled FROM channels WHERE id = $1', [channelId])).toEqual([
      { enabled: true },
    ]);
    const listed = (await listChannels(TEST_DATABASE_URL)).find(
      (channel) => channel.id === channelId,
    );
    expect(listed).toMatchObject({ id: channelId, enabled: true });
  });

  it('exposes the enabled state through registration and the channel list', async () => {
    const channel = await createChannelFixture();

    const registered = (await listChannels(TEST_DATABASE_URL)).find(
      (listed) => listed.id === channel.id,
    );
    expect(registered).toMatchObject({ id: channel.id, enabled: true });

    await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: false,
      expectedUpdatedAt: await currentUpdatedAt(channel.id),
      actorUserId: await seededAdminId(),
    });

    const disabled = (await listChannels(TEST_DATABASE_URL)).find(
      (listed) => listed.id === channel.id,
    );
    expect(disabled).toMatchObject({ id: channel.id, enabled: false });
  });
});

describe('disabling a channel', () => {
  it('unpublishes only published routines and leaves drafts and unpublished routines untouched', async () => {
    const channel = await createChannelFixture();
    const publishedVideoId = uniqueVideoId();
    const draftVideoId = uniqueVideoId();
    const unpublishedVideoId = uniqueVideoId();
    const publishedTitle = `Published Removal ${uniqueToken()}`;
    await insertRoutine(channel.id, {
      videoId: publishedVideoId,
      title: publishedTitle,
      status: 'published',
      version: 4,
    });
    await insertRoutine(channel.id, {
      videoId: draftVideoId,
      title: `Draft Removal ${uniqueToken()}`,
      status: 'draft',
      version: 2,
    });
    await insertRoutine(channel.id, {
      videoId: unpublishedVideoId,
      title: `Unpublished Removal ${uniqueToken()}`,
      status: 'unpublished',
      version: 3,
    });

    const result = await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: false,
      expectedUpdatedAt: await currentUpdatedAt(channel.id),
      actorUserId: await seededAdminId(),
    });

    expect(result.changed).toBe(true);
    expect(result.unpublishedRoutines).toBe(1);
    expect(result.channel).toMatchObject({ id: channel.id, enabled: false });
    expect(await readRoutine(publishedVideoId)).toMatchObject({
      id: expect.any(String),
      channel_id: channel.id,
      title: publishedTitle,
      status: 'unpublished',
      version: 5,
    });
    expect(await readRoutine(draftVideoId)).toMatchObject({ status: 'draft', version: 2 });
    expect(await readRoutine(unpublishedVideoId)).toMatchObject({
      status: 'unpublished',
      version: 3,
    });
    expect(await query('SELECT enabled FROM channels WHERE id = $1', [channel.id])).toEqual([
      { enabled: false },
    ]);
  });

  it('re-enables the channel without republishing any routine', async () => {
    const channel = await createChannelFixture();
    const publishedVideoId = uniqueVideoId();
    const publishedId = await insertRoutine(channel.id, {
      videoId: publishedVideoId,
      title: `Former Published ${uniqueToken()}`,
      status: 'published',
      version: 1,
    });

    await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: false,
      expectedUpdatedAt: await currentUpdatedAt(channel.id),
      actorUserId: await seededAdminId(),
    });
    const result = await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: true,
      expectedUpdatedAt: await currentUpdatedAt(channel.id),
      actorUserId: await seededAdminId(),
    });

    expect(result.changed).toBe(true);
    expect(result.unpublishedRoutines).toBe(0);
    expect(result.channel).toMatchObject({ id: channel.id, enabled: true });
    expect(await readRoutine(publishedVideoId)).toMatchObject({
      id: publishedId,
      status: 'unpublished',
      version: 2,
    });
    expect(await query('SELECT enabled FROM channels WHERE id = $1', [channel.id])).toEqual([
      { enabled: true },
    ]);
  });

  it('treats repeated disable and enable calls as idempotent and audits each effective change once', async () => {
    const actor = await createFreshActor();
    const channel = await createChannelFixture();
    const videoId = uniqueVideoId();
    await insertRoutine(channel.id, {
      videoId,
      title: `Repeat State ${uniqueToken()}`,
      status: 'published',
      version: 1,
    });

    const firstDisable = await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: false,
      expectedUpdatedAt: await currentUpdatedAt(channel.id),
      actorUserId: actor.id,
    });
    const secondDisable = await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: false,
      expectedUpdatedAt: await currentUpdatedAt(channel.id),
      actorUserId: actor.id,
    });
    const firstEnable = await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: true,
      expectedUpdatedAt: await currentUpdatedAt(channel.id),
      actorUserId: actor.id,
    });
    const secondEnable = await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: true,
      expectedUpdatedAt: await currentUpdatedAt(channel.id),
      actorUserId: actor.id,
    });

    expect(firstDisable).toMatchObject({ changed: true, unpublishedRoutines: 1 });
    expect(secondDisable).toMatchObject({ changed: false, unpublishedRoutines: 0 });
    expect(secondDisable.channel.enabled).toBe(false);
    expect(firstEnable).toMatchObject({ changed: true, unpublishedRoutines: 0 });
    expect(secondEnable).toMatchObject({ changed: false, unpublishedRoutines: 0 });
    expect(secondEnable.channel.enabled).toBe(true);
    expect(await readRoutine(videoId)).toMatchObject({ status: 'unpublished', version: 2 });
    expect(await auditCountForActor(actor.id, 'channel.disabled')).toBe(1);
    expect(await auditCountForActor(actor.id, 'channel.enabled')).toBe(1);
  });
});

describe('channel status audit events', () => {
  it('records one audited event per effective change with the acting admin and transition count', async () => {
    const actor = await createFreshActor();
    const channel = await createChannelFixture();
    const videoId = uniqueVideoId();
    await insertRoutine(channel.id, {
      videoId,
      title: `Audit Removal ${uniqueToken()}`,
      status: 'published',
      version: 1,
    });

    await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: false,
      expectedUpdatedAt: await currentUpdatedAt(channel.id),
      actorUserId: actor.id,
    });
    await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: true,
      expectedUpdatedAt: await currentUpdatedAt(channel.id),
      actorUserId: actor.id,
    });

    const events = await query(
      `SELECT action, entity, actor_user_id, metadata
         FROM audit_events
        WHERE actor_user_id = $1 AND action IN ('channel.disabled', 'channel.enabled')
        ORDER BY action`,
      [actor.id],
    );

    expect(events).toHaveLength(2);
    const disabled = events.find((event) => event.action === 'channel.disabled');
    const enabled = events.find((event) => event.action === 'channel.enabled');
    expect(disabled).toMatchObject({
      entity: 'channel',
      actor_user_id: actor.id,
      metadata: {
        channelId: channel.id,
        youtubeChannelId: channel.youtubeChannelId,
        enabled: false,
        previousEnabled: true,
        unpublishedRoutines: 1,
      },
    });
    expect(enabled).toMatchObject({
      entity: 'channel',
      actor_user_id: actor.id,
      metadata: {
        channelId: channel.id,
        youtubeChannelId: channel.youtubeChannelId,
        enabled: true,
        previousEnabled: false,
        unpublishedRoutines: 0,
      },
    });
    expect(disabled?.metadata as ChannelAuditMetadata).toMatchObject({
      channelId: channel.id,
      youtubeChannelId: channel.youtubeChannelId,
    });
    const serialised = JSON.stringify(events);
    expect(serialised).not.toContain(TEST_DATABASE_URL);
    expect(serialised).not.toContain(actor.password);
    expect(serialised).not.toContain('postgres://');
  });
});

describe('channel status authorisation', () => {
  it('returns not_found for an unknown channel without writing an audit event', async () => {
    const channelId = randomUUID();
    const error = await captureChannelError(
      setChannelEnabled(TEST_DATABASE_URL, {
        channelId,
        enabled: false,
        expectedUpdatedAt: new Date(0).toISOString(),
        actorUserId: await seededAdminId(),
      }),
    );

    expect(error.code).toBe('not_found');
    expect(await auditCountForChannel(channelId)).toBe(0);
  });

  it('rejects a non-admin actor with invalid and leaves the channel and routines unchanged', async () => {
    const channel = await createChannelFixture();
    const videoId = uniqueVideoId();
    await insertRoutine(channel.id, {
      videoId,
      title: `Non Admin Removal ${uniqueToken()}`,
      status: 'published',
      version: 1,
    });

    const error = await captureChannelError(
      setChannelEnabled(TEST_DATABASE_URL, {
        channelId: channel.id,
        enabled: false,
        expectedUpdatedAt: await currentUpdatedAt(channel.id),
        actorUserId: randomUUID(),
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await query('SELECT enabled FROM channels WHERE id = $1', [channel.id])).toEqual([
      { enabled: true },
    ]);
    expect(await readRoutine(videoId)).toMatchObject({ status: 'published', version: 1 });
    expect(await auditCountForChannel(channel.id)).toBe(0);
  });

  it('rejects a disabled admin actor with invalid and leaves the channel and routines unchanged', async () => {
    const channel = await createChannelFixture();
    const videoId = uniqueVideoId();
    await insertRoutine(channel.id, {
      videoId,
      title: `Disabled Admin Removal ${uniqueToken()}`,
      status: 'published',
      version: 1,
    });

    const error = await captureChannelError(
      setChannelEnabled(TEST_DATABASE_URL, {
        channelId: channel.id,
        enabled: false,
        expectedUpdatedAt: await currentUpdatedAt(channel.id),
        actorUserId: await disabledAdminId(),
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await query('SELECT enabled FROM channels WHERE id = $1', [channel.id])).toEqual([
      { enabled: true },
    ]);
    expect(await readRoutine(videoId)).toMatchObject({ status: 'published', version: 1 });
    expect(await auditCountForChannel(channel.id)).toBe(0);
  });
});

describe('channel removal and sync', () => {
  it('imports nothing from a disabled channel', async () => {
    const channel = await createChannelFixture();
    await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: false,
      expectedUpdatedAt: await currentUpdatedAt(channel.id),
      actorUserId: await seededAdminId(),
    });
    const videoId = uniqueVideoId();
    const result = await runSync({
      databaseUrl: TEST_DATABASE_URL,
      client: createYoutubeClient(channel.youtubeChannelId, [
        { videoId, title: `Disabled Channel Upload ${uniqueToken()}` },
      ]),
    });
    for (const run of syncRuns(result)) {
      createdRunIds.add(run.runId);
    }

    expect(result.status).toBe('completed');
    expect(syncRuns(result).some((run) => run.channelId === channel.id)).toBe(false);
    expect(await readRoutine(videoId)).toBeUndefined();
    expect(
      await query(
        'SELECT source_item_id, reason_code FROM import_issues WHERE run_id = ANY($1::uuid[])',
        [syncRuns(result).map((run) => run.runId)],
      ),
    ).toEqual([]);
  });

  it('imports new drafts from a re-enabled channel while former routines stay unpublished', async () => {
    const channel = await createChannelFixture();
    const existingVideoId = uniqueVideoId();
    await insertRoutine(channel.id, {
      videoId: existingVideoId,
      title: `Former Routine ${uniqueToken()}`,
      status: 'published',
      version: 6,
    });
    await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: false,
      expectedUpdatedAt: await currentUpdatedAt(channel.id),
      actorUserId: await seededAdminId(),
    });
    await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: true,
      expectedUpdatedAt: await currentUpdatedAt(channel.id),
      actorUserId: await seededAdminId(),
    });
    const newVideoId = uniqueVideoId();
    const result = await runSync({
      databaseUrl: TEST_DATABASE_URL,
      client: createYoutubeClient(channel.youtubeChannelId, [
        { videoId: existingVideoId, title: `Refreshed Former ${uniqueToken()}` },
        { videoId: newVideoId, title: `New Import ${uniqueToken()}` },
      ]),
    });
    for (const run of syncRuns(result)) {
      createdRunIds.add(run.runId);
    }

    expect(result.status).toBe('completed');
    expect(await readRoutine(existingVideoId)).toMatchObject({
      channel_id: channel.id,
      status: 'unpublished',
      version: 7,
    });
    expect(await readRoutine(newVideoId)).toMatchObject({
      channel_id: channel.id,
      status: 'draft',
      version: 1,
    });
    expect(await issuesForRun(runForChannel(result, channel.id).runId)).toEqual([]);
  });
});

describe('channel removal and public discovery', () => {
  it('removes disabled channel routines from public listing, search and detail', async () => {
    const channel = await createChannelFixture();
    const token = uniqueToken();
    const title = `Channel Removal Public ${token}`;
    const videoId = uniqueVideoId();
    const routineId = await insertRoutine(channel.id, {
      videoId,
      title,
      status: 'published',
      version: 1,
    });
    const catalog = getCatalogService(TEST_DATABASE_URL);

    expect((await catalog.searchPublishedRoutines(token)).totalCount).toBe(1);
    expect(
      (await catalog.listPublishedRoutines()).some((routine) => routine.id === routineId),
    ).toBe(true);
    expect(await catalog.getPublishedRoutine(routineId)).not.toBeNull();

    await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: false,
      expectedUpdatedAt: await currentUpdatedAt(channel.id),
      actorUserId: await seededAdminId(),
    });

    expect((await catalog.searchPublishedRoutines(token)).totalCount).toBe(0);
    expect(
      (await catalog.listPublishedRoutines()).some((routine) => routine.id === routineId),
    ).toBe(false);
    expect(await catalog.getPublishedRoutine(routineId)).toBeNull();

    let failure: unknown;
    try {
      await loadRoutinePage(catalog, routineId);
    } catch (error) {
      failure = error;
    }
    expect(failure).toMatchObject({ status: 404 });
    expect(JSON.stringify(failure)).not.toContain(title);
  });
});
