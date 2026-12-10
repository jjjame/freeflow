import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CHANNEL_ID,
  HIPS_TAG,
  PUBLISHED_ROUTINE,
  REVIEW_DRAFT_ROUTINE,
  REVIEW_MISSING_IDENTITY_ROUTINE,
  REVIEW_NON_POSITIVE_DURATION_ROUTINE,
  REVIEW_SEED_CHANNELS,
  REVIEW_SEED_ROUTINE_TAGS,
  REVIEW_SEED_ROUTINES,
  REVIEW_SEED_TAGS,
  REVIEW_UNLINKED_CHANNEL_ROUTINE,
  REVIEW_WHITESPACE_TITLE_ROUTINE,
  SEEDED_CHANNELS,
} from '../../src/lib/catalog-fixture';
import type { PublicationIssue, ReviewRoutine } from '../../src/lib/review';
import { ReviewError } from '../../src/lib/review';
import { createAdminAccount } from '../../src/lib/server/admin';
import { getCatalogService } from '../../src/lib/server/catalog';
import { registerChannel } from '../../src/lib/server/channels';
import { runSync } from '../../src/lib/server/import';
import {
  getReviewRoutine,
  listReviewRoutines,
  publishRoutine,
  saveReviewRoutine,
  unpublishRoutine,
} from '../../src/lib/server/review';
import { createTag } from '../../src/lib/server/taxonomy';
import type { YoutubeClient } from '../../src/lib/server/youtube';
import type { Tag, TagKind } from '../../src/lib/taxonomy';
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
const actorPassword = 'freeflow-review-actor-password';
const createdRoutineIds = new Set<string>();
const createdChannelIds = new Set<string>();
const createdTagIds = new Set<string>();
const createdRunIds = new Set<string>();
const seededChannels = [...SEEDED_CHANNELS, ...REVIEW_SEED_CHANNELS];

interface InsertRoutineInput {
  id?: string;
  youtubeVideoId?: string;
  channelId?: string;
  title: string;
  sourceTitle?: string;
  sourceDescription?: string;
  durationSeconds: number;
  status?: 'draft' | 'published' | 'unpublished';
  sourceStatus?: 'available' | 'unavailable';
  classification?: 'clear' | 'uncertain';
  updatedAt?: string;
}

interface InvalidPublicationCase {
  routine: typeof REVIEW_WHITESPACE_TITLE_ROUTINE;
  issue: PublicationIssue;
  message: string;
}

interface DatabaseFailure {
  code: string | undefined;
}

const invalidPublicationCases: InvalidPublicationCase[] = [
  {
    routine: REVIEW_WHITESPACE_TITLE_ROUTINE,
    issue: 'missing_title',
    message: 'Enter an editorial title.',
  },
  {
    routine: REVIEW_MISSING_IDENTITY_ROUTINE,
    issue: 'missing_source_identity',
    message: 'Publication blocked. Resolve the listed requirements and try again.',
  },
  {
    routine: REVIEW_NON_POSITIVE_DURATION_ROUTINE,
    issue: 'non_positive_duration',
    message: 'Publication blocked. Resolve the listed requirements and try again.',
  },
  {
    routine: REVIEW_UNLINKED_CHANNEL_ROUTINE,
    issue: 'missing_channel',
    message: 'Publication blocked. Resolve the listed requirements and try again.',
  },
];

async function query(text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  const result = await pool.query(text, values);
  return result.rows as Record<string, unknown>[];
}

function uniqueVideoId(): string {
  return `v${randomUUID().replaceAll('-', '').slice(0, 10)}`;
}

function uniqueYoutubeChannelId(): string {
  return `UC${randomUUID().replaceAll('-', '').slice(0, 22)}`;
}

async function seededAdminId(): Promise<string> {
  const rows = await query('SELECT id FROM users WHERE email = $1', ['admin@freeflow.test']);
  const id = rows[0]?.id;
  if (!id) {
    throw new Error('The seeded admin account is required');
  }
  return String(id);
}

async function createFreshActor(): Promise<{ id: string; password: string }> {
  const email = `review-actor-${randomUUID()}@freeflow.test`;
  const account = await createAdminAccount(TEST_DATABASE_URL, {
    email,
    password: actorPassword,
  });
  return { id: account.id, password: actorPassword };
}

async function createReviewTag(kind: TagKind, label: string, actorUserId: string): Promise<Tag> {
  const tag = await createTag(TEST_DATABASE_URL, {
    kind,
    name: `${label} ${randomUUID()}`,
    actorUserId,
  });
  createdTagIds.add(tag.id);
  return tag;
}

async function createReviewChannel(youtubeChannelId = uniqueYoutubeChannelId()) {
  const channel = await registerChannel(TEST_DATABASE_URL, {
    youtubeChannelId,
    displayName: `Review Channel ${randomUUID()}`,
    enabled: true,
    actorUserId: await seededAdminId(),
    method: 'manual',
  });
  createdChannelIds.add(channel.id);
  return channel;
}

async function insertRoutine(input: InsertRoutineInput): Promise<string> {
  const id = input.id ?? randomUUID();
  await query(
    `INSERT INTO routines (
       id, youtube_video_id, channel_id, title, source_title, source_description,
       duration_seconds, status, source_status, classification
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      id,
      input.youtubeVideoId ?? uniqueVideoId(),
      input.channelId ?? CHANNEL_ID,
      input.title,
      input.sourceTitle ?? input.title,
      input.sourceDescription ?? 'Review source description',
      input.durationSeconds,
      input.status ?? 'draft',
      input.sourceStatus ?? 'available',
      input.classification ?? 'clear',
    ],
  );
  if (input.updatedAt) {
    await query('UPDATE routines SET updated_at = $2 WHERE id = $1', [id, input.updatedAt]);
  }
  createdRoutineIds.add(id);
  return id;
}

async function assignTags(routineId: string, tagIds: string[]): Promise<void> {
  for (const tagId of tagIds) {
    await query('INSERT INTO routine_tags (routine_id, tag_id) VALUES ($1, $2)', [
      routineId,
      tagId,
    ]);
  }
}

async function readRoutineByVideoId(videoId: string): Promise<Record<string, unknown> | undefined> {
  const rows = await query(
    `SELECT id, title, source_title, source_description, duration_seconds, status,
            source_status, classification
       FROM routines WHERE youtube_video_id = $1`,
    [videoId],
  );
  return rows[0];
}

async function auditCount(actorUserId: string, action: string): Promise<number> {
  const rows = await query(
    'SELECT count(*)::int AS count FROM audit_events WHERE actor_user_id = $1 AND action = $2',
    [actorUserId, action],
  );
  return Number(rows[0]?.count);
}

async function routineAuditEvents(actorUserId: string, action: string) {
  return query(
    'SELECT action, actor_user_id, metadata FROM audit_events WHERE actor_user_id = $1 AND action = $2 ORDER BY created_at ASC, ctid ASC',
    [actorUserId, action],
  );
}

async function captureReviewError(operation: Promise<unknown>): Promise<ReviewError> {
  try {
    await operation;
  } catch (error) {
    expect(error).toBeInstanceOf(ReviewError);
    return error as ReviewError;
  }
  throw new Error('Expected the review operation to fail');
}

async function captureDatabaseError(operation: Promise<unknown>): Promise<DatabaseFailure> {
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

function sortedTagIds(routine: ReviewRoutine | null): string[] {
  return (routine?.tags ?? []).map((tag) => tag.id).sort();
}

function refreshClient(channelYoutubeId: string, uploads: RecordedUpload[]): YoutubeClient {
  const playlistId = `UU-${channelYoutubeId}`;
  return {
    async resolveUploadsPlaylistId(channelId) {
      return channelId === channelYoutubeId ? playlistId : `UU-empty-${channelId}`;
    },
    async listUploads(requestedPlaylistId, pageToken) {
      if (requestedPlaylistId === playlistId && pageToken === undefined) {
        return asUploadsPage(uploads);
      }
      return { items: [], nextPageToken: null };
    },
    async getVideos(videoIds) {
      return asYoutubeVideos(uploads).filter(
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
  const routineIds = [...createdRoutineIds];
  const channelIds = [...createdChannelIds];
  const tagIds = [...createdTagIds];
  const runIds = [...createdRunIds];
  await query('DELETE FROM routine_tags WHERE routine_id = ANY($1::uuid[])', [routineIds]);
  await query('DELETE FROM routines WHERE id = ANY($1::uuid[])', [routineIds]);
  await query('DELETE FROM channel_default_tags WHERE channel_id = ANY($1::uuid[])', [channelIds]);
  await query('DELETE FROM channels WHERE id = ANY($1::uuid[])', [channelIds]);
  await query('DELETE FROM tags WHERE id = ANY($1::uuid[])', [tagIds]);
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

describe('review seed contract', () => {
  it('seeds the review channel, tags and routines in the catalog fixture contract', async () => {
    const channels = await query(
      'SELECT id, youtube_channel_id, display_name FROM channels WHERE id = ANY($1::uuid[]) ORDER BY id',
      [REVIEW_SEED_CHANNELS.map((channel) => channel.id)],
    );
    expect(channels).toHaveLength(REVIEW_SEED_CHANNELS.length);
    expect(channels).toEqual(
      expect.arrayContaining(
        REVIEW_SEED_CHANNELS.map((channel) => ({
          id: channel.id,
          youtube_channel_id: channel.youtubeChannelId,
          display_name: channel.displayName,
        })),
      ),
    );

    const tags = await query(
      'SELECT id, kind, name FROM tags WHERE id = ANY($1::uuid[]) ORDER BY id',
      [REVIEW_SEED_TAGS.map((tag) => tag.id)],
    );
    expect(tags).toHaveLength(REVIEW_SEED_TAGS.length);
    expect(tags).toEqual(
      expect.arrayContaining(
        REVIEW_SEED_TAGS.map((tag) => ({ id: tag.id, kind: tag.kind, name: tag.name })),
      ),
    );

    const routines = await query(
      `SELECT id, youtube_video_id, channel_id, title, status, source_status,
              source_title, source_description, classification
         FROM routines WHERE id = ANY($1::uuid[]) ORDER BY id`,
      [REVIEW_SEED_ROUTINES.map((routine) => routine.id)],
    );
    expect(routines).toHaveLength(REVIEW_SEED_ROUTINES.length);
    for (const expected of REVIEW_SEED_ROUTINES) {
      expect(routines.find((routine) => routine.id === expected.id)).toMatchObject({
        id: expected.id,
        youtube_video_id: expected.youtubeVideoId,
        channel_id: expected.channelId,
        title: expected.title,
        status: expected.status,
        source_status: expected.sourceStatus,
        source_title: expected.sourceTitle,
        source_description: expected.sourceDescription,
        classification: expected.classification,
      });
    }

    const publishedRows = await query(
      `SELECT id, youtube_video_id, channel_id, title, status, source_status,
              source_title, source_description, classification
         FROM routines WHERE id = $1`,
      [PUBLISHED_ROUTINE.id],
    );
    const published = publishedRows[0];
    expect(published).toMatchObject({
      title: 'Morning Mobility Reset',
      source_title: 'Updated Mobility Routine',
      source_description: 'Refreshed source',
      classification: 'clear',
    });

    const reviewTags = await query(
      'SELECT routine_id, tag_id FROM routine_tags WHERE routine_id = ANY($1::uuid[]) ORDER BY routine_id, tag_id',
      [REVIEW_SEED_ROUTINE_TAGS.map((routineTag) => routineTag.routineId)],
    );
    for (const expected of REVIEW_SEED_ROUTINE_TAGS) {
      expect(reviewTags).toContainEqual({ routine_id: expected.routineId, tag_id: expected.tagId });
    }
    expect(reviewTags).toContainEqual({ routine_id: REVIEW_DRAFT_ROUTINE.id, tag_id: HIPS_TAG.id });
  });
});

describe('review listing and loading', () => {
  it('lists routines newest-edited first and then by id across every status', async () => {
    const channel = await createReviewChannel();
    const older = await insertRoutine({
      channelId: channel.id,
      title: `Review Older ${randomUUID()}`,
      durationSeconds: 300,
      status: 'draft',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    const tieFirst = randomUUID();
    const tieSecond = randomUUID();
    const tiedA = await insertRoutine({
      id: tieFirst,
      channelId: channel.id,
      title: `Review Tied A ${randomUUID()}`,
      durationSeconds: 400,
      status: 'published',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    const tiedB = await insertRoutine({
      id: tieSecond,
      channelId: channel.id,
      title: `Review Tied B ${randomUUID()}`,
      durationSeconds: 500,
      status: 'unpublished',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    const newest = await insertRoutine({
      channelId: channel.id,
      title: `Review Newest ${randomUUID()}`,
      durationSeconds: 600,
      status: 'published',
      updatedAt: '2026-01-03T00:00:00.000Z',
    });
    const expectedIds = [newest, ...[tiedA, tiedB].sort(), older];

    const listed = (await listReviewRoutines(TEST_DATABASE_URL)).filter((routine) =>
      expectedIds.includes(routine.id),
    );

    expect(listed.map((routine) => routine.id)).toEqual(expectedIds);
    expect(listed.find((routine) => routine.id === tiedB)).toMatchObject({
      status: 'unpublished',
      version: 1,
      channelName: channel.displayName,
      durationSeconds: 500,
    });
  });

  it('loads source and editorial fields, tags, version, issues and last routine audit', async () => {
    const channel = await createReviewChannel();
    const actor = await createFreshActor();
    const bodyTag = await createReviewTag('body_focus', 'Loaded Body', actor.id);
    const disciplineTag = await createReviewTag('discipline', 'Loaded Discipline', actor.id);
    const routineId = await insertRoutine({
      channelId: channel.id,
      title: 'Loaded Editorial Title',
      sourceTitle: 'Loaded Source Title',
      sourceDescription: 'Loaded source description',
      durationSeconds: 915,
      status: 'draft',
      sourceStatus: 'available',
      classification: 'clear',
    });
    await assignTags(routineId, [bodyTag.id, disciplineTag.id]);

    const routine = await getReviewRoutine(TEST_DATABASE_URL, routineId);

    expect(routine).toMatchObject({
      id: routineId,
      title: 'Loaded Editorial Title',
      status: 'draft',
      version: 1,
      channelName: channel.displayName,
      channelYoutubeId: channel.youtubeChannelId,
      channelId: channel.id,
      durationSeconds: 915,
      sourceTitle: 'Loaded Source Title',
      sourceDescription: 'Loaded source description',
      sourceStatus: 'available',
      classification: 'clear',
      publicationIssues: [],
      lastAuditAction: null,
      lastAuditAt: null,
    });
    expect(sortedTagIds(routine)).toEqual([bodyTag.id, disciplineTag.id].sort());
    expect(routine?.tags).toEqual(
      expect.arrayContaining([
        { id: bodyTag.id, kind: 'body_focus', name: bodyTag.name },
        { id: disciplineTag.id, kind: 'discipline', name: disciplineTag.name },
      ]),
    );
  });

  it('returns null for unknown and malformed routine ids', async () => {
    await expect(getReviewRoutine(TEST_DATABASE_URL, randomUUID())).resolves.toBeNull();
    await expect(getReviewRoutine(TEST_DATABASE_URL, 'not-a-routine-id')).resolves.toBeNull();
  });
});

describe('editorial saves', () => {
  it('trims the title, replaces the tag set, increments the version and audits once', async () => {
    const actor = await createFreshActor();
    const routineId = await insertRoutine({
      title: 'Original Editorial Title',
      durationSeconds: 600,
    });
    const initialTag = await createReviewTag('body_focus', 'Initial Body', actor.id);
    const disciplineTag = await createReviewTag('discipline', 'Saved Discipline', actor.id);
    const equipmentTag = await createReviewTag('equipment', 'Saved Equipment', actor.id);
    await assignTags(routineId, [initialTag.id]);

    await saveReviewRoutine(TEST_DATABASE_URL, {
      routineId,
      expectedVersion: 1,
      title: '  Corrected Editorial Title  ',
      tagIds: [disciplineTag.id, equipmentTag.id],
      actorUserId: actor.id,
    });

    const routine = await getReviewRoutine(TEST_DATABASE_URL, routineId);
    expect(routine).toMatchObject({
      title: 'Corrected Editorial Title',
      status: 'draft',
      version: 2,
      lastAuditAction: 'routine.editorial.updated',
    });
    expect(typeof routine?.lastAuditAt).toBe('string');
    expect(routine?.lastAuditAt).not.toBe('');
    expect(sortedTagIds(routine)).toEqual([disciplineTag.id, equipmentTag.id].sort());

    const events = await routineAuditEvents(actor.id, 'routine.editorial.updated');
    expect(events).toHaveLength(1);
    expect(events[0]?.actor_user_id).toBe(actor.id);
    const serialised = JSON.stringify(events[0]?.metadata);
    expect(serialised).toContain(routineId);
    expect(serialised).toContain('Corrected Editorial Title');
    expect(serialised).toContain(disciplineTag.id);
    expect(serialised).toContain(equipmentTag.id);
    expect(serialised).not.toContain(TEST_DATABASE_URL);
    expect(serialised).not.toContain(actor.password);
    expect(serialised).not.toContain('postgres://');
  });

  it('rejects a whitespace-only title with the missing title issue and no mutation', async () => {
    const actor = await createFreshActor();
    const routineId = await insertRoutine({ title: 'Untouched Title', durationSeconds: 600 });
    const tag = await createReviewTag('body_focus', 'Untouched Body', actor.id);
    await assignTags(routineId, [tag.id]);

    const error = await captureReviewError(
      saveReviewRoutine(TEST_DATABASE_URL, {
        routineId,
        expectedVersion: 1,
        title: '  \t ',
        tagIds: [tag.id],
        actorUserId: actor.id,
      }),
    );

    expect(error.code).toBe('validation');
    expect(error.issues).toEqual(['missing_title']);
    const routine = await getReviewRoutine(TEST_DATABASE_URL, routineId);
    expect(routine).toMatchObject({ title: 'Untouched Title', version: 1 });
    expect(sortedTagIds(routine)).toEqual([tag.id]);
    expect(await auditCount(actor.id, 'routine.editorial.updated')).toBe(0);
  });

  it('rejects an unknown tag selection with invalid and no mutation', async () => {
    const actor = await createFreshActor();
    const routineId = await insertRoutine({
      title: 'Untouched Tagged Title',
      durationSeconds: 600,
    });

    const error = await captureReviewError(
      saveReviewRoutine(TEST_DATABASE_URL, {
        routineId,
        expectedVersion: 1,
        title: 'Rejected Tag Title',
        tagIds: [randomUUID()],
        actorUserId: actor.id,
      }),
    );

    expect(error.code).toBe('invalid');
    const routine = await getReviewRoutine(TEST_DATABASE_URL, routineId);
    expect(routine).toMatchObject({ title: 'Untouched Tagged Title', version: 1 });
    expect(sortedTagIds(routine)).toEqual([]);
    expect(await auditCount(actor.id, 'routine.editorial.updated')).toBe(0);
  });

  it('rejects unknown and malformed routine ids with not_found', async () => {
    const actor = await createFreshActor();
    for (const routineId of [randomUUID(), 'not-a-routine-id']) {
      const error = await captureReviewError(
        saveReviewRoutine(TEST_DATABASE_URL, {
          routineId,
          expectedVersion: 1,
          title: 'Missing Routine',
          tagIds: [],
          actorUserId: actor.id,
        }),
      );
      expect(error.code).toBe('not_found');
    }
  });
});

describe('publication', () => {
  it('publishes a corrected routine so it becomes searchable and body-filterable', async () => {
    const actor = await createFreshActor();
    const routineId = await insertRoutine({
      title: 'Draft Before Publish',
      sourceTitle: 'Source Before Publish',
      durationSeconds: 600,
    });
    const disciplineTag = await createReviewTag('discipline', 'Published Discipline', actor.id);
    const correctedTitle = `Published Corrected ${randomUUID()}`;

    await publishRoutine(TEST_DATABASE_URL, {
      routineId,
      expectedVersion: 1,
      title: `  ${correctedTitle}  `,
      tagIds: [HIPS_TAG.id, disciplineTag.id],
      actorUserId: actor.id,
    });

    const routine = await getReviewRoutine(TEST_DATABASE_URL, routineId);
    expect(routine).toMatchObject({
      title: correctedTitle,
      status: 'published',
      version: 2,
      publicationIssues: [],
      lastAuditAction: 'routine.published',
    });
    expect(sortedTagIds(routine)).toEqual([HIPS_TAG.id, disciplineTag.id].sort());

    const catalog = getCatalogService(TEST_DATABASE_URL);
    const search = await catalog.searchPublishedRoutines(correctedTitle);
    expect(search.routines.map((result) => result.id)).toEqual([routineId]);
    const bodySearch = await catalog.searchPublishedRoutines(correctedTitle, null, {
      body: [HIPS_TAG.slug],
    });
    expect(bodySearch.routines.map((result) => result.id)).toEqual([routineId]);
    await expect(catalog.getPublishedRoutine(routineId)).resolves.toMatchObject({
      id: routineId,
      title: correctedTitle,
    });

    const events = await routineAuditEvents(actor.id, 'routine.published');
    expect(events).toHaveLength(1);
    const serialised = JSON.stringify(events[0]?.metadata);
    expect(serialised).toContain(routineId);
    expect(serialised).toContain(correctedTitle);
    expect(serialised).toContain('published');
    expect(serialised).toContain(HIPS_TAG.id);
    expect(serialised).not.toContain(TEST_DATABASE_URL);
    expect(serialised).not.toContain(actor.password);
  });

  it.each(invalidPublicationCases)(
    'blocks publication for $issue and keeps the seeded draft unchanged and absent',
    async ({ routine: fixture, issue }) => {
      const actor = await createFreshActor();
      const before = await getReviewRoutine(TEST_DATABASE_URL, fixture.id);
      expect(before).not.toBeNull();
      const beforeTagIds = sortedTagIds(before);

      const error = await captureReviewError(
        publishRoutine(TEST_DATABASE_URL, {
          routineId: fixture.id,
          expectedVersion: before?.version ?? 0,
          title: fixture.title,
          tagIds: before?.tags.map((tag) => tag.id) ?? [],
          actorUserId: actor.id,
        }),
      );

      expect(error.code).toBe('validation');
      expect(error.issues).toEqual([issue]);

      const after = await getReviewRoutine(TEST_DATABASE_URL, fixture.id);
      expect(after).toMatchObject({
        id: fixture.id,
        title: before?.title,
        status: 'draft',
        version: before?.version,
      });
      expect(sortedTagIds(after)).toEqual(beforeTagIds);
      expect(await auditCount(actor.id, 'routine.published')).toBe(0);

      const catalog = getCatalogService(TEST_DATABASE_URL);
      await expect(catalog.getPublishedRoutine(fixture.id)).resolves.toBeNull();
      expect((await catalog.listPublishedRoutines()).map((result) => result.id)).not.toContain(
        fixture.id,
      );
      const searchText = (before?.title ?? '').trim() || fixture.sourceTitle || '';
      if (searchText) {
        const search = await catalog.searchPublishedRoutines(searchText);
        expect(search.routines.map((result) => result.id)).not.toContain(fixture.id);
      }
    },
  );

  it('rejects an unknown tag selection without publishing', async () => {
    const actor = await createFreshActor();
    const routineId = await insertRoutine({
      title: 'Invalid Publish Tag Draft',
      durationSeconds: 600,
    });

    const error = await captureReviewError(
      publishRoutine(TEST_DATABASE_URL, {
        routineId,
        expectedVersion: 1,
        title: 'Invalid Publish Tag Draft',
        tagIds: [randomUUID()],
        actorUserId: actor.id,
      }),
    );

    expect(error.code).toBe('invalid');
    const routine = await getReviewRoutine(TEST_DATABASE_URL, routineId);
    expect(routine).toMatchObject({ status: 'draft', version: 1 });
    expect(await auditCount(actor.id, 'routine.published')).toBe(0);
  });

  it('rejects unknown and malformed routine ids with not_found', async () => {
    const actor = await createFreshActor();
    for (const routineId of [randomUUID(), 'not-a-routine-id']) {
      const error = await captureReviewError(
        publishRoutine(TEST_DATABASE_URL, {
          routineId,
          expectedVersion: 1,
          title: 'Missing Publication',
          tagIds: [],
          actorUserId: actor.id,
        }),
      );
      expect(error.code).toBe('not_found');
    }
  });
});

describe('optimistic concurrency', () => {
  it('commits one of two saves at the same version and returns conflict to the stale editor', async () => {
    const actor = await createFreshActor();
    const routineId = await insertRoutine({ title: 'Concurrent Original', durationSeconds: 600 });
    const firstTag = await createReviewTag('equipment', 'Concurrent First', actor.id);
    const secondTag = await createReviewTag('equipment', 'Concurrent Second', actor.id);
    const firstTitle = `Concurrent First Title ${randomUUID()}`;
    const secondTitle = `Concurrent Second Title ${randomUUID()}`;

    const outcomes = await Promise.allSettled([
      saveReviewRoutine(TEST_DATABASE_URL, {
        routineId,
        expectedVersion: 1,
        title: firstTitle,
        tagIds: [firstTag.id],
        actorUserId: actor.id,
      }),
      saveReviewRoutine(TEST_DATABASE_URL, {
        routineId,
        expectedVersion: 1,
        title: secondTitle,
        tagIds: [secondTag.id],
        actorUserId: actor.id,
      }),
    ]);

    const fulfilled = outcomes.filter((outcome) => outcome.status === 'fulfilled');
    const rejected = outcomes.filter(
      (outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected',
    );
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const conflict = rejected[0]?.reason as ReviewError;
    expect(conflict).toBeInstanceOf(ReviewError);
    expect(conflict.code).toBe('conflict');

    const winner = outcomes[0]?.status === 'fulfilled' ? 'first' : 'second';
    const after = await getReviewRoutine(TEST_DATABASE_URL, routineId);
    expect(after?.title).toBe(winner === 'first' ? firstTitle : secondTitle);
    expect(sortedTagIds(after)).toEqual([winner === 'first' ? firstTag.id : secondTag.id]);
    expect(after?.version).toBe(2);
    expect(await auditCount(actor.id, 'routine.editorial.updated')).toBe(1);
  });
});

describe('repeat operations', () => {
  it('keeps one routine across publish, unpublish and publish with generic not-found after unpublish', async () => {
    const actor = await createFreshActor();
    const routineId = await insertRoutine({
      title: 'Repeat Lifecycle Draft',
      youtubeVideoId: uniqueVideoId(),
      durationSeconds: 600,
    });
    const disciplineTag = await createReviewTag('discipline', 'Lifecycle Discipline', actor.id);
    const publishedTitle = `Repeat Lifecycle Published ${randomUUID()}`;

    await publishRoutine(TEST_DATABASE_URL, {
      routineId,
      expectedVersion: 1,
      title: publishedTitle,
      tagIds: [HIPS_TAG.id, disciplineTag.id],
      actorUserId: actor.id,
    });
    const published = await getReviewRoutine(TEST_DATABASE_URL, routineId);
    expect(published).toMatchObject({ status: 'published', version: 2, title: publishedTitle });

    await unpublishRoutine(TEST_DATABASE_URL, {
      routineId,
      expectedVersion: 2,
      actorUserId: actor.id,
    });
    const unpublished = await getReviewRoutine(TEST_DATABASE_URL, routineId);
    expect(unpublished).toMatchObject({
      status: 'unpublished',
      version: 3,
      title: publishedTitle,
    });
    expect(sortedTagIds(unpublished)).toEqual(sortedTagIds(published));
    expect(unpublished?.lastAuditAction).toBe('routine.unpublished');

    const catalog = getCatalogService(TEST_DATABASE_URL);
    await expect(catalog.getPublishedRoutine(routineId)).resolves.toBeNull();
    const hiddenSearch = await catalog.searchPublishedRoutines(publishedTitle);
    expect(hiddenSearch.routines.map((result) => result.id)).not.toContain(routineId);

    await publishRoutine(TEST_DATABASE_URL, {
      routineId,
      expectedVersion: 3,
      title: publishedTitle,
      tagIds: [HIPS_TAG.id, disciplineTag.id],
      actorUserId: actor.id,
    });
    const republished = await getReviewRoutine(TEST_DATABASE_URL, routineId);
    expect(republished).toMatchObject({ status: 'published', version: 4, title: publishedTitle });
    const publicSearch = await catalog.searchPublishedRoutines(publishedTitle);
    expect(publicSearch.routines.map((result) => result.id)).toEqual([routineId]);

    const rowCount = await query(
      'SELECT count(*)::int AS count FROM routines WHERE youtube_video_id = (SELECT youtube_video_id FROM routines WHERE id = $1)',
      [routineId],
    );
    expect(Number(rowCount[0]?.count)).toBe(1);
    expect(await auditCount(actor.id, 'routine.published')).toBe(2);
    expect(await auditCount(actor.id, 'routine.unpublished')).toBe(1);
  });
});

describe('source refresh', () => {
  it('updates source-owned metadata while preserving editorial values, publication state and version', async () => {
    const actor = await createFreshActor();
    const channel = await createReviewChannel();
    const videoId = uniqueVideoId();
    const sourceTitle = `Refresh Routine ${randomUUID()}`;
    const firstUpload: RecordedUpload = {
      playlistItem: recordedPlaylistItem(
        channel.youtubeChannelId,
        videoId,
        sourceTitle,
        'First source routine',
        'none',
      ),
      video: recordedVideo(
        channel.youtubeChannelId,
        videoId,
        sourceTitle,
        'First source routine',
        'PT10M',
      ),
    };
    const firstRun = await runSync({
      databaseUrl: TEST_DATABASE_URL,
      client: refreshClient(channel.youtubeChannelId, [firstUpload]),
    });
    for (const run of syncRuns(firstRun)) {
      createdRunIds.add(run.runId);
    }
    expect(firstRun.status).toBe('completed');
    expect(runForChannel(firstRun, channel.id).status).toBe('completed');
    const imported = await readRoutineByVideoId(videoId);
    expect(imported).toBeDefined();
    const routineId = String(imported?.id);
    createdRoutineIds.add(routineId);

    const bodyTag = await createReviewTag('body_focus', 'Refresh Body', actor.id);
    const equipmentTag = await createReviewTag('equipment', 'Refresh Equipment', actor.id);
    const correctedTitle = `Refresh Editorial ${randomUUID()}`;
    await saveReviewRoutine(TEST_DATABASE_URL, {
      routineId,
      expectedVersion: 1,
      title: correctedTitle,
      tagIds: [bodyTag.id, equipmentTag.id],
      actorUserId: actor.id,
    });
    await publishRoutine(TEST_DATABASE_URL, {
      routineId,
      expectedVersion: 2,
      title: correctedTitle,
      tagIds: [bodyTag.id, equipmentTag.id],
      actorUserId: actor.id,
    });
    const beforeRefresh = await getReviewRoutine(TEST_DATABASE_URL, routineId);
    expect(beforeRefresh).toMatchObject({ status: 'published', version: 3 });
    const auditBefore = await auditCount(actor.id, 'routine.published');

    const refreshedTitle = `Refreshed Routine ${randomUUID()}`;
    const refreshedUpload: RecordedUpload = {
      playlistItem: recordedPlaylistItem(
        channel.youtubeChannelId,
        videoId,
        refreshedTitle,
        'Refreshed source routine',
        'none',
      ),
      video: recordedVideo(
        channel.youtubeChannelId,
        videoId,
        refreshedTitle,
        'Refreshed source routine',
        'PT9M',
      ),
    };
    const secondRun = await runSync({
      databaseUrl: TEST_DATABASE_URL,
      client: refreshClient(channel.youtubeChannelId, [refreshedUpload]),
    });
    for (const run of syncRuns(secondRun)) {
      createdRunIds.add(run.runId);
    }
    expect(secondRun.status).toBe('completed');
    expect(runForChannel(secondRun, channel.id).status).toBe('completed');

    const afterRefresh = await getReviewRoutine(TEST_DATABASE_URL, routineId);
    expect(afterRefresh).toMatchObject({
      title: correctedTitle,
      status: 'published',
      version: 3,
      sourceTitle: refreshedTitle,
      sourceDescription: 'Refreshed source routine',
      durationSeconds: 540,
      classification: 'clear',
    });
    expect(sortedTagIds(afterRefresh)).toEqual([bodyTag.id, equipmentTag.id].sort());
    expect(await auditCount(actor.id, 'routine.published')).toBe(auditBefore);
    await expect(
      getCatalogService(TEST_DATABASE_URL).getPublishedRoutine(routineId),
    ).resolves.toMatchObject({
      title: correctedTitle,
    });
  });
});

describe('review migration contract', () => {
  it('adds journal entry 0006_review at revision 1735689600006', () => {
    const journal = JSON.parse(
      readFileSync(new URL('../../drizzle/meta/_journal.json', import.meta.url), 'utf8'),
    ) as { entries: Array<{ idx: number; when: number; tag: string; version: string }> };
    const entry = journal.entries.find((candidate) => candidate.idx === 6);

    expect(entry).toEqual({
      idx: 6,
      version: '7',
      when: 1735689600006,
      tag: '0006_review',
      breakpoints: true,
    });
  });

  it('ships the 0006 snapshot metadata', () => {
    expect(() =>
      JSON.parse(
        readFileSync(new URL('../../drizzle/meta/0006_snapshot.json', import.meta.url), 'utf8'),
      ),
    ).not.toThrow();
  });

  it('adds a version column and allows non-positive duration only outside published state', async () => {
    const columns = await query(
      `SELECT data_type, is_nullable, column_default
         FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'routines' AND column_name = 'version'`,
    );
    expect(columns).toEqual([{ data_type: 'integer', is_nullable: 'NO', column_default: '1' }]);

    const constraint = await query(
      `SELECT pg_get_constraintdef(oid) AS definition
         FROM pg_constraint
        WHERE conname = 'routines_duration_positive'`,
    );
    const definition = String(constraint[0]?.definition ?? '');
    expect(definition).toContain("status <> 'published'");
    expect(definition).toContain('duration_seconds > 0');

    const draftId = randomUUID();
    await query(
      `INSERT INTO routines (id, youtube_video_id, channel_id, title, duration_seconds, status)
       VALUES ($1, $2, $3, $4, 0, 'draft')`,
      [draftId, uniqueVideoId(), CHANNEL_ID, 'Zero Duration Draft'],
    );
    createdRoutineIds.add(draftId);
    expect(await query('SELECT id FROM routines WHERE id = $1', [draftId])).toEqual([
      { id: draftId },
    ]);

    const publishedId = randomUUID();
    const error = await captureDatabaseError(
      query(
        `INSERT INTO routines (id, youtube_video_id, channel_id, title, duration_seconds, status)
         VALUES ($1, $2, $3, $4, 0, 'published')`,
        [publishedId, uniqueVideoId(), CHANNEL_ID, 'Zero Duration Published'],
      ),
    );
    expect(error.code).toBe('23514');
  });
});
