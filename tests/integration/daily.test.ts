import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import {
  ADVANCED_TAG,
  BLOCKS_TAG,
  CHANNEL_ID,
  DRAFT_ROUTINE,
  GENERAL_POOL_ROUTINE_IDS,
  HAMSTRINGS_TAG,
  HIPS_TAG,
  INTERMEDIATE_TAG,
  SECOND_CHANNEL_ID,
  STRAP_TAG,
  STRETCHING_TAG,
  YOGA_TAG,
} from '../../src/lib/catalog-fixture';
import type { DailyResult } from '../../src/lib/daily';
import type { VisitorPreferences } from '../../src/lib/local-data';
import { ReviewError } from '../../src/lib/review';
import { CatalogUnavailableError } from '../../src/lib/server/catalog';
import { selectDailyRoutine } from '../../src/lib/server/daily';
import { getReviewRoutine, listReviewRoutines, setGeneralDaily } from '../../src/lib/server/review';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const pool = new Pool({ connectionString: TEST_DATABASE_URL });
const unreachableDatabaseUrl = 'postgres://freeflow:freeflow@127.0.0.1:1/freeflow';
const DAILY_DATE = '2026-05-17';
const POST_RUN_ROUTINE_ID = '10000000-0000-4000-8000-000000000016';

const createdRoutineIds = new Set<string>();
const createdChannelIds = new Set<string>();

function uniqueVideoId(): string {
  return `d${randomUUID().replaceAll('-', '').slice(0, 11)}`;
}

async function query(text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  const result = await pool.query(text, values);
  return result.rows as Record<string, unknown>[];
}

async function createChannel(displayName: string): Promise<string> {
  const id = randomUUID();
  await query('INSERT INTO channels (id, youtube_channel_id, display_name) VALUES ($1, $2, $3)', [
    id,
    `UC-${randomUUID()}`,
    displayName,
  ]);
  createdChannelIds.add(id);
  return id;
}

interface RoutineInput {
  channelId: string;
  durationSeconds: number;
  title?: string;
  status?: 'draft' | 'published' | 'unpublished';
  sourceStatus?: 'available' | 'unavailable';
}

async function createRoutine(input: RoutineInput): Promise<string> {
  const id = randomUUID();
  const title = input.title ?? `Daily Routine ${randomUUID()}`;
  await query(
    `INSERT INTO routines (
       id, youtube_video_id, channel_id, title, source_title, source_description,
       duration_seconds, status, source_status, classification
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'clear')`,
    [
      id,
      uniqueVideoId(),
      input.channelId,
      title,
      `${title} Source`,
      'Synthetic daily source description',
      input.durationSeconds,
      input.status ?? 'published',
      input.sourceStatus ?? 'available',
    ],
  );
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

async function createTaggedRoutine(input: RoutineInput & { tagIds: string[] }): Promise<string> {
  const routineId = await createRoutine(input);
  await assignTags(routineId, input.tagIds);
  return routineId;
}

function emptyPreferences(): VisitorPreferences {
  return { body: [], discipline: [], level: [], equipment: [], duration: [], channel: [] };
}

function preferences(overrides: Partial<VisitorPreferences> = {}): VisitorPreferences {
  return { ...emptyPreferences(), ...overrides };
}

function sixFacetPreferences(channelId: string): VisitorPreferences {
  return preferences({
    body: ['hamstrings'],
    discipline: ['stretching'],
    level: ['intermediate'],
    equipment: ['strap'],
    duration: ['10-20'],
    channel: [channelId],
  });
}

const matchingTagIds = [HAMSTRINGS_TAG.id, STRETCHING_TAG.id, INTERMEDIATE_TAG.id, STRAP_TAG.id];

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

async function requireGeneralDailyColumn(): Promise<void> {
  const columns = await query(
    `SELECT column_name
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'routines' AND column_name = 'general_daily'`,
  );
  expect(columns).toHaveLength(1);
}

async function auditEventsFor(routineId: string): Promise<Record<string, unknown>[]> {
  return query(
    `SELECT action, actor_user_id, metadata
       FROM audit_events
      WHERE action = 'routine.general_pool.updated' AND metadata->>'routineId' = $1
      ORDER BY created_at ASC, ctid ASC`,
    [routineId],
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

async function assignGeneralDaily(
  routineId: string,
  generalDaily: boolean,
  actorUserId: string,
): Promise<void> {
  const rows = await query('SELECT version FROM routines WHERE id = $1', [routineId]);
  const expectedVersion = Number(rows[0]?.version);
  await setGeneralDaily(TEST_DATABASE_URL, {
    routineId,
    expectedVersion,
    generalDaily,
    actorUserId,
  });
}

function expectNoMatch(result: DailyResult, expectedPreferences: VisitorPreferences): void {
  expect(result).toMatchObject({
    status: 'no_match',
    date: DAILY_DATE,
    routine: null,
    candidates: [],
  });
  expect(result.preferences).toEqual(expectedPreferences);
  expect(result.preferencesKey.trim()).not.toBe('');
}

afterAll(async () => {
  const routineIds = [...createdRoutineIds];
  const channelIds = [...createdChannelIds];
  if (routineIds.length > 0) {
    await query('DELETE FROM routine_tags WHERE routine_id = ANY($1::uuid[])', [routineIds]);
    await query("DELETE FROM audit_events WHERE metadata->>'routineId' = ANY($1::text[])", [
      routineIds,
    ]);
    await query('DELETE FROM routines WHERE id = ANY($1::uuid[])', [routineIds]);
  }
  if (channelIds.length > 0) {
    await query('DELETE FROM channels WHERE id = ANY($1::uuid[])', [channelIds]);
  }
  await query(
    "DELETE FROM audit_events WHERE action = 'routine.general_pool.updated' AND metadata->>'routineId' = ANY($1::text[])",
    [GENERAL_POOL_ROUTINE_IDS],
  );
  await pool.end();
});

describe('daily candidate eligibility', () => {
  it('selects a published available routine that satisfies all six facets', async () => {
    const result = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: sixFacetPreferences(SECOND_CHANNEL_ID),
      date: DAILY_DATE,
    });

    expect(result).toMatchObject({
      status: 'selected',
      date: DAILY_DATE,
      preferences: sixFacetPreferences(SECOND_CHANNEL_ID),
      routine: {
        id: POST_RUN_ROUTINE_ID,
        title: 'Post-Run Recovery',
        channel: 'MOBILITY LAB',
        durationSeconds: 616,
        sourceStatus: 'available',
      },
    });
    expect(result.preferencesKey.trim()).not.toBe('');
  });

  it('broadens a facet when multiple values are requested', async () => {
    const channelId = await createChannel('Daily Multi Value Channel');
    const routineId = await createTaggedRoutine({
      channelId,
      durationSeconds: 610,
      tagIds: [HIPS_TAG.id],
    });

    const result = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: preferences({ body: ['hips', 'hamstrings'], channel: [channelId] }),
      date: DAILY_DATE,
    });

    expect(result).toMatchObject({ status: 'selected', routine: { id: routineId } });
  });

  it('includes descendants of a selected body focus', async () => {
    const channelId = await createChannel('Daily Descendant Channel');
    const routineId = await createTaggedRoutine({
      channelId,
      durationSeconds: 610,
      tagIds: [HAMSTRINGS_TAG.id],
    });

    const result = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: preferences({ body: ['lower-body'], channel: [channelId] }),
      date: DAILY_DATE,
    });

    expect(result).toMatchObject({
      status: 'selected',
      routine: { id: routineId, sourceStatus: 'available' },
    });
  });

  it('excludes a routine that violates the requested body focus', async () => {
    const channelId = await createChannel('Daily Body Focus');
    await createTaggedRoutine({
      channelId,
      durationSeconds: 616,
      tagIds: [HIPS_TAG.id, STRETCHING_TAG.id, INTERMEDIATE_TAG.id, STRAP_TAG.id],
    });

    const result = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: sixFacetPreferences(channelId),
      date: DAILY_DATE,
    });

    expectNoMatch(result, sixFacetPreferences(channelId));
  });

  it('excludes a routine whose duration lies outside the requested range', async () => {
    const channelId = await createChannel('Daily Duration');
    await createTaggedRoutine({
      channelId,
      durationSeconds: 1200,
      tagIds: matchingTagIds,
    });

    const result = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: sixFacetPreferences(channelId),
      date: DAILY_DATE,
    });

    expectNoMatch(result, sixFacetPreferences(channelId));
  });

  it('places a boundary duration in the range that begins at the boundary', async () => {
    const channelId = await createChannel('Daily Duration Boundary');
    const routineId = await createTaggedRoutine({
      channelId,
      durationSeconds: 1200,
      tagIds: matchingTagIds,
    });

    const belowBoundary = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: preferences({ duration: ['10-20'], channel: [channelId] }),
      date: DAILY_DATE,
    });
    expectNoMatch(belowBoundary, preferences({ duration: ['10-20'], channel: [channelId] }));

    const atBoundary = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: preferences({ duration: ['20-30'], channel: [channelId] }),
      date: DAILY_DATE,
    });
    expect(atBoundary).toMatchObject({ status: 'selected', routine: { id: routineId } });
  });

  it('excludes a routine whose discipline does not match', async () => {
    const channelId = await createChannel('Daily Discipline');
    await createTaggedRoutine({
      channelId,
      durationSeconds: 616,
      tagIds: [HAMSTRINGS_TAG.id, YOGA_TAG.id, INTERMEDIATE_TAG.id, STRAP_TAG.id],
    });

    const result = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: sixFacetPreferences(channelId),
      date: DAILY_DATE,
    });

    expectNoMatch(result, sixFacetPreferences(channelId));
  });

  it('excludes a routine whose experience level does not match', async () => {
    const channelId = await createChannel('Daily Experience Level');
    await createTaggedRoutine({
      channelId,
      durationSeconds: 616,
      tagIds: [HAMSTRINGS_TAG.id, STRETCHING_TAG.id, ADVANCED_TAG.id, STRAP_TAG.id],
    });

    const result = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: sixFacetPreferences(channelId),
      date: DAILY_DATE,
    });

    expectNoMatch(result, sixFacetPreferences(channelId));
  });

  it('excludes a routine whose equipment does not match', async () => {
    const channelId = await createChannel('Daily Equipment');
    await createTaggedRoutine({
      channelId,
      durationSeconds: 616,
      tagIds: [HAMSTRINGS_TAG.id, STRETCHING_TAG.id, INTERMEDIATE_TAG.id, BLOCKS_TAG.id],
    });

    const result = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: sixFacetPreferences(channelId),
      date: DAILY_DATE,
    });

    expectNoMatch(result, sixFacetPreferences(channelId));
  });

  it('excludes a routine that belongs to a different channel', async () => {
    const requestedChannelId = await createChannel('Daily Requested Channel');
    const otherChannelId = await createChannel('Daily Other Channel');
    await createTaggedRoutine({
      channelId: otherChannelId,
      durationSeconds: 616,
      tagIds: matchingTagIds,
    });

    const requestedPreferences = sixFacetPreferences(requestedChannelId);
    const result = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: requestedPreferences,
      date: DAILY_DATE,
    });

    expectNoMatch(result, requestedPreferences);
  });

  const ineligibleCases: [
    string,
    'draft' | 'published' | 'unpublished',
    'available' | 'unavailable',
  ][] = [
    ['draft', 'draft', 'available'],
    ['unpublished', 'unpublished', 'available'],
    ['source unavailable', 'published', 'unavailable'],
  ];

  for (const [label, status, sourceStatus] of ineligibleCases) {
    it(`excludes a ${label} candidate even when every facet matches`, async () => {
      const channelId = await createChannel(`Daily ${label} Channel`);
      await createTaggedRoutine({
        channelId,
        durationSeconds: 616,
        status,
        sourceStatus,
        tagIds: matchingTagIds,
      });

      const requestedPreferences = sixFacetPreferences(channelId);
      const result = await selectDailyRoutine(TEST_DATABASE_URL, {
        preferences: requestedPreferences,
        date: DAILY_DATE,
      });

      expectNoMatch(result, requestedPreferences);
    });
  }

  it('selects a published available candidate on an otherwise crowded channel', async () => {
    const channelId = await createChannel('Daily Crowded Channel');
    await createTaggedRoutine({
      channelId,
      durationSeconds: 616,
      status: 'draft',
      tagIds: matchingTagIds,
    });
    await createTaggedRoutine({
      channelId,
      durationSeconds: 616,
      status: 'unpublished',
      tagIds: matchingTagIds,
    });
    await createTaggedRoutine({
      channelId,
      durationSeconds: 616,
      sourceStatus: 'unavailable',
      tagIds: matchingTagIds,
    });
    const publishedId = await createTaggedRoutine({
      channelId,
      durationSeconds: 616,
      tagIds: matchingTagIds,
    });

    const result = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: sixFacetPreferences(channelId),
      date: DAILY_DATE,
    });

    expect(result).toMatchObject({ status: 'selected', routine: { id: publishedId } });
  });
});

describe('daily candidate list', () => {
  it('returns every eligible routine with full details in a deterministic order', async () => {
    const channelId = await createChannel('Daily Candidates Order Channel');
    const firstId = await createRoutine({
      channelId,
      durationSeconds: 610,
      title: 'Daily Candidate Alpha',
    });
    const secondId = await createRoutine({
      channelId,
      durationSeconds: 620,
      title: 'Daily Candidate Beta',
    });
    await createRoutine({ channelId, durationSeconds: 630, status: 'draft' });
    await createRoutine({ channelId, durationSeconds: 640, status: 'unpublished' });
    await createRoutine({ channelId, durationSeconds: 650, sourceStatus: 'unavailable' });
    await assignTags(firstId, matchingTagIds);
    await assignTags(secondId, matchingTagIds);
    const requestedPreferences = sixFacetPreferences(channelId);

    const first = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: requestedPreferences,
      date: DAILY_DATE,
    });
    const second = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: requestedPreferences,
      date: DAILY_DATE,
    });

    expect(first.status).toBe('selected');
    expect(first.candidates).toHaveLength(2);
    expect(first.candidates.map((candidate) => candidate.id).sort()).toEqual(
      [firstId, secondId].sort(),
    );
    expect(first.candidates).toEqual(second.candidates);
    expect(first.candidates.map((candidate) => candidate.id)).toContain(first.routine?.id);

    const candidate = first.candidates.find((entry) => entry.id === firstId);
    expect(candidate).toMatchObject({
      id: firstId,
      title: 'Daily Candidate Alpha',
      channel: 'Daily Candidates Order Channel',
      durationSeconds: 610,
      sourceStatus: 'available',
    });
    expect(candidate?.tags.map((tag) => tag.slug).sort()).toEqual([
      'hamstrings',
      'intermediate',
      'strap',
      'stretching',
    ]);
  });

  it('omits a current routine that became unavailable and keeps the remaining candidates', async () => {
    const channelId = await createChannel('Daily Candidates Revalidation Channel');
    const currentId = await createRoutine({ channelId, durationSeconds: 610 });
    const remainingId = await createRoutine({ channelId, durationSeconds: 620 });
    await query('UPDATE routines SET source_status = $2 WHERE id = $1', [currentId, 'unavailable']);
    const requestedPreferences = preferences({ channel: [channelId] });

    const result = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: requestedPreferences,
      date: DAILY_DATE,
      currentRoutineId: currentId,
    });

    expect(result.status).toBe('selected');
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({ id: remainingId, sourceStatus: 'available' });
    expect(result.routine?.id).toBe(remainingId);
  });
});

describe('general daily pool', () => {
  it('selects an empty preference set only from the curated general pool', async () => {
    const result = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: emptyPreferences(),
      date: DAILY_DATE,
    });

    expect(result).toMatchObject({
      status: 'selected',
      date: DAILY_DATE,
      routine: { sourceStatus: 'available' },
    });
    expect(GENERAL_POOL_ROUTINE_IDS).toContain(result.routine?.id);
    expect(result.candidates).toBeDefined();
    expect(result.candidates.length).toBeGreaterThan(0);
    for (const candidate of result.candidates) {
      expect(GENERAL_POOL_ROUTINE_IDS).toContain(candidate.id);
    }
  });

  it('never substitutes a general pool routine for a non-empty no-match', async () => {
    const channelId = await createChannel('Daily Empty Channel');
    const requestedPreferences = preferences({ channel: [channelId] });

    const result = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: requestedPreferences,
      date: DAILY_DATE,
    });

    expectNoMatch(result, requestedPreferences);
  });

  it('returns pool_empty when no general pool routine is eligible', async () => {
    const adminId = await seededAdminId();
    try {
      for (const routineId of GENERAL_POOL_ROUTINE_IDS) {
        await assignGeneralDaily(routineId, false, adminId);
      }

      const result = await selectDailyRoutine(TEST_DATABASE_URL, {
        preferences: emptyPreferences(),
        date: DAILY_DATE,
      });

      expect(result).toMatchObject({
        status: 'pool_empty',
        date: DAILY_DATE,
        routine: null,
        candidates: [],
      });
    } finally {
      for (const routineId of GENERAL_POOL_ROUTINE_IDS) {
        try {
          await assignGeneralDaily(routineId, true, adminId);
        } catch {
          void 0;
        }
      }
    }
  });
});

describe('current routine revalidation', () => {
  it('returns the current routine unchanged when it still satisfies the request', async () => {
    const channelId = await createChannel('Daily Current Eligible Channel');
    const routineId = await createTaggedRoutine({
      channelId,
      durationSeconds: 616,
      tagIds: matchingTagIds,
    });
    const requestedPreferences = sixFacetPreferences(channelId);

    const result = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: requestedPreferences,
      date: DAILY_DATE,
      currentRoutineId: routineId,
    });

    expect(result).toMatchObject({ status: 'selected', routine: { id: routineId } });
  });

  const ineligibleCurrentCases: [
    string,
    'unpublished' | 'published',
    'available' | 'unavailable',
  ][] = [
    ['unpublished', 'unpublished', 'available'],
    ['source unavailable', 'published', 'unavailable'],
  ];

  for (const [label, status, sourceStatus] of ineligibleCurrentCases) {
    it(`does not retain a current routine that became ${label}`, async () => {
      const channelId = await createChannel(`Daily Current ${label} Channel`);
      const routineId = await createTaggedRoutine({
        channelId,
        durationSeconds: 616,
        tagIds: matchingTagIds,
      });
      await query('UPDATE routines SET status = $2, source_status = $3 WHERE id = $1', [
        routineId,
        status,
        sourceStatus,
      ]);
      const requestedPreferences = sixFacetPreferences(channelId);

      const result = await selectDailyRoutine(TEST_DATABASE_URL, {
        preferences: requestedPreferences,
        date: DAILY_DATE,
        currentRoutineId: routineId,
      });

      expectNoMatch(result, requestedPreferences);
    });
  }

  it('replaces a current routine that violates changed preferences', async () => {
    const channelId = await createChannel('Daily Current Changed Channel');
    const currentId = await createTaggedRoutine({
      channelId,
      durationSeconds: 616,
      tagIds: [HIPS_TAG.id, STRETCHING_TAG.id, INTERMEDIATE_TAG.id, STRAP_TAG.id],
    });
    const replacementId = await createTaggedRoutine({
      channelId,
      durationSeconds: 616,
      tagIds: matchingTagIds,
    });
    const requestedPreferences = sixFacetPreferences(channelId);

    const result = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: requestedPreferences,
      date: DAILY_DATE,
      currentRoutineId: currentId,
    });

    expect(result).toMatchObject({ status: 'selected', routine: { id: replacementId } });
    expect(result.routine?.id).not.toBe(currentId);
  });
});

describe('deterministic daily selection', () => {
  it('returns the same routine for repeated calls with the same date and preferences', async () => {
    const channelId = await createChannel('Daily Deterministic Channel');
    const firstId = await createTaggedRoutine({
      channelId,
      durationSeconds: 610,
      tagIds: [HIPS_TAG.id],
    });
    const secondId = await createTaggedRoutine({
      channelId,
      durationSeconds: 620,
      tagIds: [HAMSTRINGS_TAG.id],
    });
    const requestedPreferences = preferences({ body: ['lower-body'], channel: [channelId] });

    const first = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: requestedPreferences,
      date: DAILY_DATE,
    });
    const second = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: requestedPreferences,
      date: DAILY_DATE,
    });

    expect(first.status).toBe('selected');
    expect(second).toMatchObject({ status: 'selected', routine: { id: first.routine?.id } });
    expect([firstId, secondId]).toContain(first.routine?.id);
  });

  it('keeps different dates and preference keys within the eligible candidates', async () => {
    const channelId = await createChannel('Daily Date Variation Channel');
    const firstId = await createTaggedRoutine({
      channelId,
      durationSeconds: 610,
      tagIds: [HIPS_TAG.id],
    });
    const secondId = await createTaggedRoutine({
      channelId,
      durationSeconds: 620,
      tagIds: [HAMSTRINGS_TAG.id],
    });
    const requestedPreferences = preferences({ body: ['lower-body'], channel: [channelId] });

    const nextDay = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: requestedPreferences,
      date: '2026-05-18',
    });
    const narrower = await selectDailyRoutine(TEST_DATABASE_URL, {
      preferences: preferences({ body: ['hamstrings'], channel: [channelId] }),
      date: DAILY_DATE,
    });

    expect(nextDay).toMatchObject({ status: 'selected' });
    expect([firstId, secondId]).toContain(nextDay.routine?.id);
    expect(narrower).toMatchObject({ status: 'selected', routine: { id: secondId } });
  });
});

describe('daily selection failure handling', () => {
  it('surfaces database failure as catalogue unavailable rather than an empty result', async () => {
    await expect(
      selectDailyRoutine(unreachableDatabaseUrl, {
        preferences: emptyPreferences(),
        date: DAILY_DATE,
      }),
    ).rejects.toBeInstanceOf(CatalogUnavailableError);
  });
});

describe('general daily migration and audit', () => {
  it('adds a non-null boolean general_daily column defaulting to false', async () => {
    const columns = await query(
      `SELECT data_type, is_nullable, column_default
         FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'routines' AND column_name = 'general_daily'`,
    );

    expect(columns).toEqual([{ data_type: 'boolean', is_nullable: 'NO', column_default: 'false' }]);
  });

  it('applies the false default to a routine inserted without the flag', async () => {
    await requireGeneralDailyColumn();
    const routineId = await createRoutine({ channelId: CHANNEL_ID, durationSeconds: 700 });

    const rows = await query('SELECT general_daily FROM routines WHERE id = $1', [routineId]);

    expect(rows).toEqual([{ general_daily: false }]);
  });

  it('seeds only the chosen general pool routines with the flag', async () => {
    await requireGeneralDailyColumn();
    const poolRows = await query(
      'SELECT id, general_daily FROM routines WHERE id = ANY($1::uuid[]) ORDER BY id',
      [GENERAL_POOL_ROUTINE_IDS],
    );
    expect(poolRows).toHaveLength(GENERAL_POOL_ROUTINE_IDS.length);
    for (const row of poolRows) {
      expect(row.general_daily).toBe(true);
    }

    const nonPoolRows = await query('SELECT id, general_daily FROM routines WHERE id = $1', [
      DRAFT_ROUTINE.id,
    ]);
    expect(nonPoolRows).toEqual([{ id: DRAFT_ROUTINE.id, general_daily: false }]);
  });

  it('updates the flag, increments the version and audits both changes with the actor', async () => {
    const actorUserId = await seededAdminId();
    const routineId = await createRoutine({ channelId: CHANNEL_ID, durationSeconds: 700 });

    const marked = await setGeneralDaily(TEST_DATABASE_URL, {
      routineId,
      expectedVersion: 1,
      generalDaily: true,
      actorUserId,
    });
    expect(marked).toMatchObject({ id: routineId, generalDaily: true, version: 2 });
    expect(
      await query('SELECT general_daily, version FROM routines WHERE id = $1', [routineId]),
    ).toEqual([{ general_daily: true, version: 2 }]);

    const unmarked = await setGeneralDaily(TEST_DATABASE_URL, {
      routineId,
      expectedVersion: 2,
      generalDaily: false,
      actorUserId,
    });
    expect(unmarked).toMatchObject({ id: routineId, generalDaily: false, version: 3 });
    expect(
      await query('SELECT general_daily, version FROM routines WHERE id = $1', [routineId]),
    ).toEqual([{ general_daily: false, version: 3 }]);

    const events = await auditEventsFor(routineId);
    expect(events).toHaveLength(2);
    for (const event of events) {
      expect(event).toMatchObject({
        action: 'routine.general_pool.updated',
        actor_user_id: actorUserId,
      });
      const metadata = event.metadata as Record<string, unknown>;
      expect(metadata.routineId).toBe(routineId);
      expect(Object.values(metadata)).toContain(true);
      expect(Object.values(metadata)).toContain(false);
    }
  });

  it('rejects a stale version with conflict and changes no flag or audit', async () => {
    const actorUserId = await seededAdminId();
    const routineId = await createRoutine({ channelId: CHANNEL_ID, durationSeconds: 700 });

    const error = await captureReviewError(
      setGeneralDaily(TEST_DATABASE_URL, {
        routineId,
        expectedVersion: 999,
        generalDaily: true,
        actorUserId,
      }),
    );

    expect(error.code).toBe('conflict');
    expect(
      await query('SELECT general_daily, version FROM routines WHERE id = $1', [routineId]),
    ).toEqual([{ general_daily: false, version: 1 }]);
    expect(await auditEventsFor(routineId)).toEqual([]);
  });

  const rejectedActors: [string, () => Promise<string>][] = [
    ['disabled', disabledAdminId],
    ['unknown', async () => randomUUID()],
  ];

  for (const [label, resolveActor] of rejectedActors) {
    it(`rejects a ${label} actor with invalid and changes no flag or audit`, async () => {
      const actorUserId = await resolveActor();
      const routineId = await createRoutine({ channelId: CHANNEL_ID, durationSeconds: 700 });

      const error = await captureReviewError(
        setGeneralDaily(TEST_DATABASE_URL, {
          routineId,
          expectedVersion: 1,
          generalDaily: true,
          actorUserId,
        }),
      );

      expect(error.code).toBe('invalid');
      expect(
        await query('SELECT general_daily, version FROM routines WHERE id = $1', [routineId]),
      ).toEqual([{ general_daily: false, version: 1 }]);
      expect(await auditEventsFor(routineId)).toEqual([]);
    });
  }

  it('lists and loads the general daily flag for the admin review', async () => {
    const routineId = await createRoutine({ channelId: CHANNEL_ID, durationSeconds: 700 });

    const listed = (await listReviewRoutines(TEST_DATABASE_URL)).find(
      (routine) => routine.id === routineId,
    );
    expect(listed).toMatchObject({ generalDaily: false });

    const detail = await getReviewRoutine(TEST_DATABASE_URL, routineId);
    expect(detail).toMatchObject({ generalDaily: false });
  });
});
