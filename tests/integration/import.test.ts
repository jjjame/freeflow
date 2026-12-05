import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import type { Tag, TagKind } from '../../src/lib/taxonomy';
import { getCatalogService } from '../../src/lib/server/catalog';
import { registerChannel } from '../../src/lib/server/channels';
import { runSync } from '../../src/lib/server/import';
import type { ImportIssueReason } from '../../src/lib/server/import-rules';
import { createLogger } from '../../src/lib/server/logger';
import { createTag } from '../../src/lib/server/taxonomy';
import type { UploadsPage, YoutubeClient } from '../../src/lib/server/youtube';
import { TEST_DATABASE_URL } from '../fixtures/database';
import {
  FIXTURE_OTHER_CHANNEL_ID,
  asUploadsPage,
  asYoutubeVideos,
  identityConflictUpload,
  malformedIdentityUpload,
  missingIdentityUpload,
  recordedPlaylistItem,
  recordedVideo,
  type RecordedUpload,
  type RecordedVideoOverrides,
} from '../fixtures/youtube';

const { Pool } = pg;

const pool = new Pool({ connectionString: TEST_DATABASE_URL });
const createdChannelIds = new Set<string>();
const createdTagIds = new Set<string>();
const createdRunIds = new Set<string>();

interface FakeChannelFixture {
  channelId: string;
  playlistId: string;
  pages: UploadsPage[];
  videos: ReturnType<typeof asYoutubeVideos>;
}

interface CapturedLogger {
  logger: ReturnType<typeof createLogger>;
  records: Record<string, unknown>[];
}

interface RejectionCase {
  name: string;
  reason: ImportIssueReason;
  upload: (channelId: string, videoId: string) => RecordedUpload;
}

async function query(text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  const result = await pool.query(text, values);
  return result.rows as Record<string, unknown>[];
}

function uniqueToken(): string {
  return randomUUID().replaceAll('-', '').slice(0, 10);
}

function uniqueChannelId(): string {
  return `UC-${randomUUID()}`;
}

function uniqueVideoId(): string {
  return `v${randomUUID().replaceAll('-', '').slice(0, 10)}`;
}

let cachedAdminId: string | undefined;

async function seededAdminId(): Promise<string> {
  if (cachedAdminId) {
    return cachedAdminId;
  }
  const rows = await query('SELECT id FROM users WHERE email = $1', ['admin@freeflow.test']);
  const id = rows[0]?.id;
  if (!id) {
    throw new Error('The seeded admin account is required');
  }
  cachedAdminId = String(id);
  return cachedAdminId;
}

async function createTokenTag(kind: TagKind, label: string, token: string): Promise<Tag> {
  const tag = await createTag(TEST_DATABASE_URL, {
    kind,
    name: `${label}${token}`,
    actorUserId: await seededAdminId(),
  });
  createdTagIds.add(tag.id);
  return tag;
}

async function registerFixtureChannel(
  youtubeChannelId: string,
  defaults: Array<{ kind: TagKind; tagId: string }> = [],
) {
  const channel = await registerChannel(TEST_DATABASE_URL, {
    youtubeChannelId,
    displayName: `Import Channel ${uniqueToken()}`,
    defaults,
    actorUserId: await seededAdminId(),
  });
  createdChannelIds.add(channel.id);
  return channel;
}

function uploadRecord(
  channelId: string,
  videoId: string,
  title: string,
  description: string,
  duration: string,
  overrides: RecordedVideoOverrides = {},
): RecordedUpload {
  return {
    playlistItem: recordedPlaylistItem(channelId, videoId, title, description),
    video: recordedVideo(channelId, videoId, title, description, duration, overrides),
  };
}

function fixtureFor(
  channelId: string,
  uploads: RecordedUpload[],
  pages?: UploadsPage[],
): FakeChannelFixture {
  return {
    channelId,
    playlistId: `UU-${channelId}`,
    pages: pages ?? [asUploadsPage(uploads)],
    videos: asYoutubeVideos(uploads),
  };
}

function createFakeClient(fixtures: FakeChannelFixture[]): YoutubeClient {
  const byPlaylist = new Map(fixtures.map((fixture) => [fixture.playlistId, fixture]));
  return {
    async resolveUploadsPlaylistId(channelId) {
      return (
        fixtures.find((fixture) => fixture.channelId === channelId)?.playlistId ??
        `UU-empty-${channelId}`
      );
    },
    async listUploads(playlistId, pageToken) {
      const fixture = byPlaylist.get(playlistId);
      if (!fixture) {
        return { items: [], nextPageToken: null };
      }
      const pageIndex = pageToken === undefined ? 0 : Number(pageToken);
      return fixture.pages[pageIndex] ?? { items: [], nextPageToken: null };
    },
    async getVideos(videoIds) {
      return fixtures
        .flatMap((fixture) => fixture.videos)
        .filter((video) => video.videoId !== undefined && videoIds.includes(video.videoId));
    },
  };
}

function capturedLogger(): CapturedLogger {
  const records: Record<string, unknown>[] = [];
  return {
    records,
    logger: createLogger({
      role: 'sync',
      identifier: `sync-${randomUUID()}`,
      sink: (record) => {
        records.push(record);
      },
    }),
  };
}

function deferredSignal(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

async function syncWith(fixtures: FakeChannelFixture[]) {
  const { logger, records } = capturedLogger();
  const result = await runSync({
    databaseUrl: TEST_DATABASE_URL,
    client: createFakeClient(fixtures),
    logger,
  });
  createdRunIds.add(result.runId);
  return { result, records };
}

async function readRoutine(videoId: string): Promise<Record<string, unknown> | undefined> {
  const rows = await query(
    `SELECT id, youtube_video_id, channel_id, title, source_title, source_description,
            duration_seconds, status, source_status, classification
       FROM routines WHERE youtube_video_id = $1`,
    [videoId],
  );
  return rows[0];
}

async function routineTagIds(routineId: string): Promise<string[]> {
  const rows = await query('SELECT tag_id FROM routine_tags WHERE routine_id = $1 ORDER BY tag_id', [
    routineId,
  ]);
  return rows.map((row) => String(row.tag_id));
}

async function issuesForRun(
  runId: string,
): Promise<Array<{ source_item_id: string; reason_code: string }>> {
  const rows = await query(
    'SELECT source_item_id, reason_code FROM import_issues WHERE run_id = $1 ORDER BY source_item_id',
    [runId],
  );
  return rows.map((row) => ({
    source_item_id: String(row.source_item_id),
    reason_code: String(row.reason_code),
  }));
}

async function countTags(): Promise<number> {
  const rows = await query('SELECT count(*)::int AS count FROM tags');
  return Number(rows[0]?.count);
}

async function captureDatabaseError(operation: Promise<unknown>): Promise<{ code?: string }> {
  try {
    await operation;
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : undefined;
    return { code };
  }
  throw new Error('Expected the database to reject the statement');
}

const rejectionCases: RejectionCase[] = [
  {
    name: 'a malformed duration',
    reason: 'invalid_metadata',
    upload: (channelId, videoId) =>
      uploadRecord(channelId, videoId, 'Malformed Routine', '', 'not-a-duration'),
  },
  {
    name: 'a missing title',
    reason: 'missing_title',
    upload: (channelId, videoId) => uploadRecord(channelId, videoId, '   ', 'Description', 'PT5M'),
  },
  {
    name: 'a missing identity',
    reason: 'missing_identity',
    upload: (channelId) => missingIdentityUpload(channelId),
  },
  {
    name: 'a live broadcast',
    reason: 'live_or_upcoming',
    upload: (channelId, videoId) =>
      uploadRecord(channelId, videoId, 'Live Routine', '', 'PT5M', {
        liveBroadcastContent: 'live',
      }),
  },
  {
    name: 'an upcoming broadcast',
    reason: 'live_or_upcoming',
    upload: (channelId, videoId) =>
      uploadRecord(channelId, videoId, 'Upcoming Routine', '', 'PT5M', {
        liveBroadcastContent: 'upcoming',
      }),
  },
  {
    name: 'a zero duration',
    reason: 'non_positive_duration',
    upload: (channelId, videoId) =>
      uploadRecord(channelId, videoId, 'Zero Duration Routine', '', 'PT0S'),
  },
  {
    name: 'a private video',
    reason: 'source_not_public',
    upload: (channelId, videoId) =>
      uploadRecord(channelId, videoId, 'Private Routine', '', 'PT5M', {
        privacyStatus: 'private',
      }),
  },
  {
    name: 'a deleted video',
    reason: 'source_deleted',
    upload: (channelId, videoId) =>
      uploadRecord(channelId, videoId, 'Deleted Routine', '', 'PT5M', {
        uploadStatus: 'deleted',
      }),
  },
  {
    name: 'a non-embeddable video',
    reason: 'not_embeddable',
    upload: (channelId, videoId) =>
      uploadRecord(channelId, videoId, 'Non Embeddable Routine', '', 'PT5M', {
        embeddable: false,
      }),
  },
  {
    name: 'a malformed identity',
    reason: 'invalid_metadata',
    upload: (channelId) => malformedIdentityUpload(channelId),
  },
  {
    name: 'a conflicting video channel',
    reason: 'identity_conflict',
    upload: (channelId) => identityConflictUpload(channelId, FIXTURE_OTHER_CHANNEL_ID),
  },
];

afterAll(async () => {
  const channelIds = [...createdChannelIds];
  const tagIds = [...createdTagIds];
  const runIds = [...createdRunIds];
  await query(
    `DELETE FROM routine_tags
      WHERE routine_id IN (SELECT id FROM routines WHERE channel_id = ANY($1::uuid[]))`,
    [channelIds],
  );
  await query('DELETE FROM routines WHERE channel_id = ANY($1::uuid[])', [channelIds]);
  await query('DELETE FROM channel_default_tags WHERE channel_id = ANY($1::uuid[])', [channelIds]);
  await query('DELETE FROM channels WHERE id = ANY($1::uuid[])', [channelIds]);
  await query('DELETE FROM tags WHERE id = ANY($1::uuid[])', [tagIds]);
  await query('DELETE FROM import_issues WHERE run_id = ANY($1::uuid[])', [runIds]);
  await query('DELETE FROM import_runs WHERE id = ANY($1::uuid[])', [runIds]);
  await pool.end();
});

describe('allowlisted upload import', () => {
  it('imports a clear upload as one draft with source metadata, classification and suggested tags', async () => {
    const token = uniqueToken();
    const channelId = uniqueChannelId();
    const defaultTag = await createTokenTag('body_focus', 'DefaultFocus', token);
    await createTokenTag('body_focus', 'RuleFocus', token);
    const disciplineTag = await createTokenTag('discipline', 'Discipline', token);
    const channel = await registerFixtureChannel(channelId, [
      { kind: 'body_focus', tagId: defaultTag.id },
    ]);
    const videoId = uniqueVideoId();
    const sourceTitle = `Clear Routine Discipline${token} RuleFocus${token}`;
    const sourceDescription = 'A steady flow practice';
    const upload = uploadRecord(
      channel.youtubeChannelId,
      videoId,
      sourceTitle,
      sourceDescription,
      'PT12M34S',
    );
    const tagsBefore = await countTags();

    const { result } = await syncWith([fixtureFor(channel.youtubeChannelId, [upload])]);

    expect(result.status).toBe('completed');
    const routine = await readRoutine(videoId);
    expect(routine).toMatchObject({
      youtube_video_id: videoId,
      channel_id: channel.id,
      title: sourceTitle,
      source_title: sourceTitle,
      source_description: sourceDescription,
      duration_seconds: 754,
      status: 'draft',
      source_status: 'available',
      classification: 'clear',
    });
    const routineId = String(routine?.id);
    expect((await routineTagIds(routineId)).sort()).toEqual(
      [defaultTag.id, disciplineTag.id].sort(),
    );
    expect(await countTags()).toBe(tagsBefore);
    const runRows = await query(
      'SELECT status, started_at, finished_at FROM import_runs WHERE id = $1',
      [result.runId],
    );
    expect(runRows[0]).toMatchObject({ status: 'completed' });
    expect(runRows[0]?.started_at).toEqual(expect.any(Date));
    expect(runRows[0]?.finished_at).toEqual(expect.any(Date));
    expect(await issuesForRun(result.runId)).toEqual([]);
    const catalog = getCatalogService(TEST_DATABASE_URL);
    expect((await catalog.searchPublishedRoutines(token)).totalCount).toBe(0);
    expect(await catalog.getPublishedRoutine(routineId)).toBeNull();
  });

  it('imports an uncertain upload as one uncertain draft and does not reject or publish it', async () => {
    const token = uniqueToken();
    const channelId = uniqueChannelId();
    const channel = await registerFixtureChannel(channelId);
    const videoId = uniqueVideoId();
    const sourceTitle = `Quiet Evening Session ${token}`;
    const sourceDescription = 'A calm wind down';
    const upload = uploadRecord(
      channel.youtubeChannelId,
      videoId,
      sourceTitle,
      sourceDescription,
      'PT10M',
    );

    const { result } = await syncWith([fixtureFor(channel.youtubeChannelId, [upload])]);

    expect(result.status).toBe('completed');
    const routine = await readRoutine(videoId);
    expect(routine).toMatchObject({
      youtube_video_id: videoId,
      channel_id: channel.id,
      title: sourceTitle,
      source_title: sourceTitle,
      source_description: sourceDescription,
      duration_seconds: 600,
      status: 'draft',
      source_status: 'available',
      classification: 'uncertain',
    });
    expect(await routineTagIds(String(routine?.id))).toEqual([]);
    expect(await issuesForRun(result.runId)).toEqual([]);
    const catalog = getCatalogService(TEST_DATABASE_URL);
    expect((await catalog.searchPublishedRoutines(token)).totalCount).toBe(0);
  });

  it('imports both pages of a paginated uploads playlist', async () => {
    const token = uniqueToken();
    const channel = await registerFixtureChannel(uniqueChannelId());
    const firstVideoId = uniqueVideoId();
    const secondVideoId = uniqueVideoId();
    const firstUpload = uploadRecord(
      channel.youtubeChannelId,
      firstVideoId,
      `Paged Routine ${token}`,
      '',
      'PT5M',
    );
    const secondUpload = uploadRecord(
      channel.youtubeChannelId,
      secondVideoId,
      `Paged Routine ${token}`,
      '',
      'PT6M',
    );

    const { result } = await syncWith([
      fixtureFor(channel.youtubeChannelId, [firstUpload, secondUpload], [
        asUploadsPage([firstUpload], '1'),
        asUploadsPage([secondUpload]),
      ]),
    ]);

    expect(result.status).toBe('completed');
    expect(await readRoutine(firstVideoId)).toMatchObject({ duration_seconds: 300 });
    expect(await readRoutine(secondVideoId)).toMatchObject({ duration_seconds: 360 });
    expect(await issuesForRun(result.runId)).toEqual([]);
  });
});

describe('invalid upload handling', () => {
  it.each(rejectionCases)(
    'creates no routine and one ImportIssue for $name',
    async ({ reason, upload: buildUpload }) => {
      const channel = await registerFixtureChannel(uniqueChannelId());
      const videoId = uniqueVideoId();
      const upload = buildUpload(channel.youtubeChannelId, videoId);
      const sourceItemId = upload.playlistItem.contentDetails.videoId ?? upload.playlistItem.id;
      const tagsBefore = await countTags();

      const { result } = await syncWith([fixtureFor(channel.youtubeChannelId, [upload])]);

      expect(result.status).toBe('completed');
      expect(
        await query('SELECT id FROM routines WHERE channel_id = $1', [channel.id]),
      ).toEqual([]);
      expect(
        await query(
          `SELECT rt.routine_id FROM routine_tags rt
             JOIN routines r ON r.id = rt.routine_id
            WHERE r.channel_id = $1`,
          [channel.id],
        ),
      ).toEqual([]);
      expect(await countTags()).toBe(tagsBefore);
      expect(await issuesForRun(result.runId)).toEqual([
        { source_item_id: sourceItemId, reason_code: reason },
      ]);
    },
  );
});

describe('source identity idempotency', () => {
  it('keeps one routine identity when the same video is imported twice', async () => {
    const channel = await registerFixtureChannel(uniqueChannelId());
    const videoId = uniqueVideoId();
    const firstUpload = uploadRecord(
      channel.youtubeChannelId,
      videoId,
      'First Routine',
      'First source',
      'PT5M',
    );
    const firstRun = await syncWith([fixtureFor(channel.youtubeChannelId, [firstUpload])]);
    const firstRoutine = await readRoutine(videoId);
    expect(firstRoutine).toBeDefined();

    const secondUpload = uploadRecord(
      channel.youtubeChannelId,
      videoId,
      'Second Routine',
      'Second source',
      'PT6M',
    );
    const secondRun = await syncWith([fixtureFor(channel.youtubeChannelId, [secondUpload])]);

    expect(firstRun.result.status).toBe('completed');
    expect(secondRun.result.status).toBe('completed');
    const secondRoutine = await readRoutine(videoId);
    expect(secondRoutine?.id).toBe(firstRoutine?.id);
    const countRows = await query(
      'SELECT count(*)::int AS count FROM routines WHERE youtube_video_id = $1',
      [videoId],
    );
    expect(countRows[0]?.count).toBe(1);
  });

  it('rejects reassigning an existing video id to another routine', async () => {
    const firstChannel = await registerFixtureChannel(uniqueChannelId());
    const secondChannel = await registerFixtureChannel(uniqueChannelId());
    const firstVideoId = uniqueVideoId();
    const secondVideoId = uniqueVideoId();
    const firstUpload = uploadRecord(
      firstChannel.youtubeChannelId,
      firstVideoId,
      'First Routine',
      '',
      'PT5M',
    );
    const secondUpload = uploadRecord(
      secondChannel.youtubeChannelId,
      secondVideoId,
      'Second Routine',
      '',
      'PT5M',
    );
    await syncWith([
      fixtureFor(firstChannel.youtubeChannelId, [firstUpload]),
      fixtureFor(secondChannel.youtubeChannelId, [secondUpload]),
    ]);
    const firstRoutine = await readRoutine(firstVideoId);
    const secondRoutine = await readRoutine(secondVideoId);
    expect(firstRoutine).toBeDefined();
    expect(secondRoutine).toBeDefined();

    const error = await captureDatabaseError(
      query('UPDATE routines SET youtube_video_id = $2 WHERE id = $1', [
        secondRoutine?.id,
        firstVideoId,
      ]),
    );

    expect(error.code).toBe('23505');
    expect((await readRoutine(firstVideoId))?.id).toBe(firstRoutine?.id);
    expect((await readRoutine(secondVideoId))?.id).toBe(secondRoutine?.id);
  });
});

describe('metadata refresh', () => {
  it('updates source fields and classification while preserving corrected title, state and tags', async () => {
    const token = uniqueToken();
    const defaultTag = await createTokenTag('body_focus', 'DefaultFocus', token);
    const adminTag = await createTokenTag('equipment', 'AdminPick', token);
    const disciplineTag = await createTokenTag('discipline', 'Discipline', token);
    const channel = await registerFixtureChannel(uniqueChannelId(), [
      { kind: 'body_focus', tagId: defaultTag.id },
    ]);
    const videoId = uniqueVideoId();
    const firstUpload = uploadRecord(
      channel.youtubeChannelId,
      videoId,
      'Quiet Session',
      'Calm source',
      'PT5M',
    );
    await syncWith([fixtureFor(channel.youtubeChannelId, [firstUpload])]);
    const imported = await readRoutine(videoId);
    expect(imported).toBeDefined();
    const routineId = String(imported?.id);
    const correctedTitle = `Admin Corrected ${token}`;
    await query('UPDATE routines SET title = $2, status = $3, source_status = $4 WHERE id = $1', [
      routineId,
      correctedTitle,
      'published',
      'unavailable',
    ]);
    await query('INSERT INTO routine_tags (routine_id, tag_id) VALUES ($1, $2)', [
      routineId,
      adminTag.id,
    ]);
    const tagsBefore = await routineTagIds(routineId);

    const secondUpload = uploadRecord(
      channel.youtubeChannelId,
      videoId,
      `Updated Routine Discipline${token}`,
      'Refreshed source',
      'PT9M',
    );
    const secondRun = await syncWith([fixtureFor(channel.youtubeChannelId, [secondUpload])]);

    expect(secondRun.result.status).toBe('completed');
    expect(await readRoutine(videoId)).toMatchObject({
      id: routineId,
      channel_id: channel.id,
      title: correctedTitle,
      status: 'published',
      source_status: 'unavailable',
      source_title: `Updated Routine Discipline${token}`,
      source_description: 'Refreshed source',
      duration_seconds: 540,
      classification: 'clear',
    });
    expect(await routineTagIds(routineId)).toEqual(tagsBefore);
    expect([...tagsBefore].sort()).toEqual([defaultTag.id, adminTag.id].sort());
    expect([...tagsBefore].sort()).not.toContain(disciplineTag.id);
    expect(await issuesForRun(secondRun.result.runId)).toEqual([]);
  });

  it('records identity_conflict and leaves the stored routine untouched when a refresh arrives under another channel', async () => {
    const token = uniqueToken();
    const defaultTag = await createTokenTag('body_focus', 'DefaultFocus', token);
    const channelA = await registerFixtureChannel(uniqueChannelId(), [
      { kind: 'body_focus', tagId: defaultTag.id },
    ]);
    const channelB = await registerFixtureChannel(uniqueChannelId());
    const videoId = uniqueVideoId();
    const firstUpload = uploadRecord(
      channelA.youtubeChannelId,
      videoId,
      'Channel A Routine',
      'Source from channel A',
      'PT5M',
    );
    await syncWith([fixtureFor(channelA.youtubeChannelId, [firstUpload])]);
    const imported = await readRoutine(videoId);
    expect(imported).toBeDefined();
    const routineId = String(imported?.id);
    await query('UPDATE routines SET title = $2, status = $3, source_status = $4 WHERE id = $1', [
      routineId,
      `Admin Channel A ${token}`,
      'published',
      'available',
    ]);
    const before = await readRoutine(videoId);
    const tagsBefore = await routineTagIds(routineId);

    const secondUpload = uploadRecord(
      channelB.youtubeChannelId,
      videoId,
      'Channel B Routine',
      'Source from channel B',
      'PT6M',
    );
    const secondRun = await syncWith([
      fixtureFor(channelA.youtubeChannelId, []),
      fixtureFor(channelB.youtubeChannelId, [secondUpload]),
    ]);

    expect(secondRun.result.status).toBe('completed');
    expect(await issuesForRun(secondRun.result.runId)).toEqual([
      { source_item_id: videoId, reason_code: 'identity_conflict' },
    ]);
    expect(await readRoutine(videoId)).toEqual(before);
    expect(await routineTagIds(routineId)).toEqual(tagsBefore);
  });
});

describe('malicious metadata safety', () => {
  it('stores malicious text literally and never writes the key, title or description to logs', async () => {
    const channel = await registerFixtureChannel(uniqueChannelId());
    const videoId = uniqueVideoId();
    const upload = {
      playlistItem: recordedPlaylistItem(
        channel.youtubeChannelId,
        videoId,
        "<script>alert('imported')</script> Routine",
        '<img src=x onerror="window.__imported=1"> flow',
      ),
      video: recordedVideo(
        channel.youtubeChannelId,
        videoId,
        "<script>alert('imported')</script> Routine",
        '<img src=x onerror="window.__imported=1"> flow',
        'PT8M',
      ),
    };
    const apiKey = 'youtube-api-key-marker';
    const { logger, records } = capturedLogger();
    const client = Object.assign(
      createFakeClient([fixtureFor(channel.youtubeChannelId, [upload])]),
      { apiKey },
    );

    const result = await runSync({ databaseUrl: TEST_DATABASE_URL, client, logger });
    createdRunIds.add(result.runId);

    expect(result.status).toBe('completed');
    const routine = await readRoutine(videoId);
    expect(routine).toMatchObject({
      title: "<script>alert('imported')</script> Routine",
      source_title: "<script>alert('imported')</script> Routine",
      source_description: '<img src=x onerror="window.__imported=1"> flow',
    });
    const dbRows = await query('SELECT row_to_json(r) AS row FROM routines r WHERE id = $1', [
      routine?.id,
    ]);
    const dbSerialised = JSON.stringify(dbRows);
    expect(dbSerialised).not.toContain(apiKey);
    const logSerialised = JSON.stringify(records);
    expect(logSerialised).not.toContain(apiKey);
    expect(logSerialised).not.toContain('<script>');
    expect(logSerialised).not.toContain('onerror');
    expect(logSerialised).not.toContain('window.__imported');
    expect((globalThis as { __imported?: unknown }).__imported).toBeUndefined();
  });

  it('records a safe ImportIssue without storing or logging malicious invalid metadata', async () => {
    const channel = await registerFixtureChannel(uniqueChannelId());
    const videoId = uniqueVideoId();
    const upload = {
      playlistItem: recordedPlaylistItem(
        channel.youtubeChannelId,
        videoId,
        "<script>alert('invalid-import')</script> Routine",
        '<img src=x onerror="window.__invalid=1"> flow',
      ),
      video: recordedVideo(
        channel.youtubeChannelId,
        videoId,
        "<script>alert('invalid-import')</script> Routine",
        '<img src=x onerror="window.__invalid=1"> flow',
        'PT0S',
      ),
    };
    const apiKey = 'youtube-api-key-marker';
    const { logger, records } = capturedLogger();
    const client = Object.assign(
      createFakeClient([fixtureFor(channel.youtubeChannelId, [upload])]),
      { apiKey },
    );

    const result = await runSync({ databaseUrl: TEST_DATABASE_URL, client, logger });
    createdRunIds.add(result.runId);

    expect(result.status).toBe('completed');
    expect(await issuesForRun(result.runId)).toEqual([
      { source_item_id: videoId, reason_code: 'non_positive_duration' },
    ]);
    const issueRows = await query(
      'SELECT row_to_json(i) AS row FROM import_issues i WHERE run_id = $1',
      [result.runId],
    );
    const issueSerialised = JSON.stringify(issueRows);
    expect(issueSerialised).not.toContain(apiKey);
    expect(issueSerialised).not.toContain('<script>');
    expect(issueSerialised).not.toContain('onerror');
    expect(issueSerialised).not.toContain('window.__invalid');
    const logSerialised = JSON.stringify(records);
    expect(logSerialised).not.toContain(apiKey);
    expect(logSerialised).not.toContain('<script>');
    expect(logSerialised).not.toContain('onerror');
    expect(logSerialised).not.toContain('window.__invalid');
  });
});

describe('overlapping sync runs', () => {
  it('serializes a second run until the first run releases its lock', async () => {
    const channel = await registerFixtureChannel(uniqueChannelId());
    const videoId = uniqueVideoId();
    const upload = uploadRecord(
      channel.youtubeChannelId,
      videoId,
      'Overlap Routine',
      '',
      'PT5M',
    );
    const fixture = fixtureFor(channel.youtubeChannelId, [upload]);
    const firstBase = createFakeClient([fixture]);
    const secondBase = createFakeClient([fixture]);
    const firstStarted = deferredSignal();
    const release = deferredSignal();
    const secondCalled = deferredSignal();
    let firstBlocked = false;
    let secondStarted = false;
    const firstClient: YoutubeClient = {
      ...firstBase,
      async listUploads(playlistId, pageToken) {
        if (!firstBlocked) {
          firstBlocked = true;
          firstStarted.resolve();
          await release.promise;
        }
        return firstBase.listUploads(playlistId, pageToken);
      },
    };
    const secondClient: YoutubeClient = {
      ...secondBase,
      async listUploads(playlistId, pageToken) {
        if (!secondStarted) {
          secondStarted = true;
          secondCalled.resolve();
        }
        return secondBase.listUploads(playlistId, pageToken);
      },
    };
    const firstLogger = capturedLogger();
    const secondLogger = capturedLogger();
    const firstRun = runSync({
      databaseUrl: TEST_DATABASE_URL,
      client: firstClient,
      logger: firstLogger.logger,
    });
    await firstStarted.promise;
    const secondRun = runSync({
      databaseUrl: TEST_DATABASE_URL,
      client: secondClient,
      logger: secondLogger.logger,
    });
    const secondProceeded = await Promise.race([
      secondCalled.promise.then(() => true),
      delay(250).then(() => false),
    ]);
    let concurrencyError: unknown;
    try {
      expect(secondProceeded).toBe(false);
      expect(secondStarted).toBe(false);
    } catch (error) {
      concurrencyError = error;
    }
    release.resolve();
    const firstResult = await firstRun;
    const secondResult = await secondRun;
    createdRunIds.add(firstResult.runId);
    createdRunIds.add(secondResult.runId);
    if (concurrencyError !== undefined) {
      throw concurrencyError;
    }
    expect(firstResult.status).toBe('completed');
    expect(secondResult.status).toBe('completed');
    const routineRows = await query('SELECT id FROM routines WHERE youtube_video_id = $1', [
      videoId,
    ]);
    expect(routineRows).toHaveLength(1);
    const requestFailedIssues = await query(
      "SELECT reason_code FROM import_issues WHERE run_id = $1 AND reason_code = 'request_failed'",
      [firstResult.runId],
    );
    expect(requestFailedIssues).toEqual([]);
  });
});
