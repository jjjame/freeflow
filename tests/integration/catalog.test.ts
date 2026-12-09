import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import {
  BLOCKS_TAG,
  BOUNDARY_CHANNEL_ID,
  CHANNEL_ID,
  COMBINATION_TAG,
  DISCIPLINE_ROUTINE_IDS,
  DRAFT_CHANNEL_ID,
  DRAFT_ROUTINE_CHANNEL,
  DRAFT_ROUTINE_DURATION_SECONDS,
  DRAFT_ROUTINE_ID,
  DRAFT_ROUTINE_TITLE,
  EQUIPMENT_ROUTINE_IDS,
  EXPERIENCE_LEVEL_ROUTINE_IDS,
  FULL_BODY_TAG,
  HIPS_TAG,
  INTERMEDIATE_TAG,
  NON_PUBLIC_ROUTINES,
  PUBLIC_ROUTINE_ORDER,
  PUBLISHED_ROUTINE_CHANNEL,
  PUBLISHED_ROUTINE_ID,
  PUBLISHED_ROUTINE_TITLE,
  PUBLISHED_ROUTINES,
  PUBLISHED_YOUTUBE_ID,
  REVIEW_BEGINNER_TAG,
  REVIEW_MAT_TAG,
  REVIEW_MOBILITY_TAG,
  REVIEW_SEED_TAGS,
  SECOND_CHANNEL_ID,
  SECOND_ROUTINE_CHANNEL,
  SEEDED_ROUTINE_TAGS,
  SEEDED_TAGS,
  STRETCHING_TAG,
  UNAVAILABLE_CHANNEL_ID,
  UNAVAILABLE_ROUTINE_ID,
  UNAVAILABLE_ROUTINE_TITLE,
  UNAVAILABLE_YOUTUBE_ID,
  UNPUBLISHED_ROUTINE_ID,
  UNPUBLISHED_ROUTINE_TITLE,
  UNSPECIFIED_FACET_ROUTINE_ID,
  YOGA_TAG,
  type CatalogFixtureRoutine,
  type CatalogFixtureTag,
} from '../../src/lib/catalog-fixture';
import {
  SEARCH_QUERY_MAX_LENGTH,
  type CatalogRoutine,
  type CatalogRoutineDetail,
  type CatalogSearchFilters,
  type CatalogSearchResult,
  type RoutineTag,
} from '../../src/lib/catalog';
import {
  CatalogUnavailableError,
  getCatalogService,
  type CatalogService,
} from '../../src/lib/server/catalog';
import {
  loadCatalogPage,
  loadCatalogSearchPage,
  loadRoutinePage,
} from '../../src/lib/server/catalog-page';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const unreachableDatabaseUrl = 'postgres://freeflow:freeflow@127.0.0.1:1/freeflow';

function catalogRoutine(routine: CatalogFixtureRoutine): CatalogRoutine {
  return {
    id: routine.id,
    title: routine.title,
    channel: routine.channel,
    durationSeconds: routine.durationSeconds,
    sourceStatus: routine.sourceStatus,
  };
}

const tagsById = new Map<string, CatalogFixtureTag>(
  [...SEEDED_TAGS, ...REVIEW_SEED_TAGS].map(
    (tag) => [tag.id, tag] as [string, CatalogFixtureTag],
  ),
);

function routineTags(routineId: string): RoutineTag[] {
  return SEEDED_ROUTINE_TAGS.filter((assignment) => assignment.routineId === routineId).map(
    (assignment) => {
      const tag = tagsById.get(assignment.tagId) as CatalogFixtureTag;
      return { id: tag.id, kind: tag.kind, name: tag.name, slug: tag.slug };
    },
  );
}

function routineDetail(routine: CatalogFixtureRoutine): CatalogRoutineDetail {
  return {
    ...catalogRoutine(routine),
    youtubeVideoId: routine.youtubeVideoId,
    tags: routineTags(routine.id),
  };
}

function expectRoutineDetail(actual: CatalogRoutineDetail | null, expected: CatalogRoutineDetail) {
  expect(actual).toMatchObject({
    id: expected.id,
    title: expected.title,
    channel: expected.channel,
    durationSeconds: expected.durationSeconds,
    sourceStatus: expected.sourceStatus,
    youtubeVideoId: expected.youtubeVideoId,
  });
  expect(actual?.tags).toHaveLength(expected.tags.length);
  expect(actual?.tags).toEqual(expect.arrayContaining(expected.tags));
}

const publishedById = new Map(PUBLISHED_ROUTINES.map((routine) => [routine.id, routine]));

const orderedPublishedRoutines = PUBLIC_ROUTINE_ORDER.map((id) =>
  catalogRoutine(publishedById.get(id) as CatalogFixtureRoutine),
);

const firstPage = orderedPublishedRoutines.slice(0, 24);
const secondPage = orderedPublishedRoutines.slice(24);
const existingPublishedOrder = PUBLIC_ROUTINE_ORDER.slice(0, 26);

const boundaryUnderTenId = 'b1000000-0000-4000-8000-000000000599';
const boundaryTenId = 'b1000000-0000-4000-8000-000000000600';
const boundaryJustUnderTwentyId = 'b1000000-0000-4000-8000-000000001199';
const boundaryTwentyId = 'b1000000-0000-4000-8000-000000001200';
const boundaryJustUnderThirtyId = 'b1000000-0000-4000-8000-000000001799';
const boundaryThirtyId = 'b1000000-0000-4000-8000-000000001800';
const boundaryJustUnderFortyFiveId = 'b1000000-0000-4000-8000-000000002699';
const boundaryFortyFiveId = 'b1000000-0000-4000-8000-000000002700';
const boundaryJustUnderSixtyId = 'b1000000-0000-4000-8000-000000003599';
const boundarySixtyId = 'b1000000-0000-4000-8000-000000003600';

const tenToTwentyRangeIds = [boundaryTenId, boundaryJustUnderTwentyId];
const tenToTwentyExpectedIds = [...existingPublishedOrder, ...tenToTwentyRangeIds];

const publishedRoutine = catalogRoutine(
  publishedById.get(PUBLISHED_ROUTINE_ID) as CatalogFixtureRoutine,
);

const publishedRoutineDetail = routineDetail(
  publishedById.get(PUBLISHED_ROUTINE_ID) as CatalogFixtureRoutine,
);

function expectedRoutines(ids: string[]): CatalogRoutine[] {
  return ids.map((id) => catalogRoutine(publishedById.get(id) as CatalogFixtureRoutine));
}

function publicOrder(ids: string[]): string[] {
  const selected = new Set(ids);
  return PUBLIC_ROUTINE_ORDER.filter((id) => selected.has(id));
}

async function allIdsForDurationRange(service: CatalogService, rangeId: string): Promise<string[]> {
  const ids: string[] = [];
  let cursor: string | null | undefined = null;
  for (;;) {
    const result = await service.searchPublishedRoutines('', cursor, { duration: [rangeId] });
    ids.push(...result.routines.map((routine) => routine.id));
    if (!result.nextCursor) {
      return ids;
    }
    cursor = result.nextCursor;
  }
}

const unavailableRoutineDetail = routineDetail(
  NON_PUBLIC_ROUTINES.find(
    (routine) => routine.id === UNAVAILABLE_ROUTINE_ID,
  ) as CatalogFixtureRoutine,
);

const emptySearchResult: CatalogSearchResult = {
  routines: [],
  totalCount: 0,
  pageNumber: 1,
  pageCount: 1,
  nextCursor: null,
};

async function updatePublishedTitle(title: string): Promise<void> {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  try {
    const values = [title, PUBLISHED_ROUTINE_ID];
    await pool.query('UPDATE routines SET title = $1 WHERE id = $2', values);
  } finally {
    await pool.end();
  }
}

const unavailableService: CatalogService = {
  async listPublishedRoutines() {
    throw new CatalogUnavailableError();
  },
  async searchPublishedRoutines() {
    throw new CatalogUnavailableError();
  },
  async listChannelOptions() {
    throw new CatalogUnavailableError();
  },
  async getPublishedRoutine() {
    throw new CatalogUnavailableError();
  },
};

describe('catalog service with real PostgreSQL', () => {
  it('lists only published available routines in stable order', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const routines = await service.listPublishedRoutines();
    expect(routines).toEqual(orderedPublishedRoutines);
    const serialized = JSON.stringify(routines);
    expect(serialized).not.toContain(DRAFT_ROUTINE_TITLE);
    expect(serialized).not.toContain(UNPUBLISHED_ROUTINE_TITLE);
    expect(serialized).not.toContain(UNAVAILABLE_ROUTINE_TITLE);
  });

  it('returns the first keyset page for an empty query', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null);
    expect(result.routines).toEqual(firstPage);
    expect(result.totalCount).toBe(36);
    expect(result.pageNumber).toBe(1);
    expect(result.pageCount).toBe(2);
    expect(result.nextCursor).not.toBeNull();
  });

  it('reaches every eligible routine exactly once across keyset pages', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const first = await service.searchPublishedRoutines('');
    const second = await service.searchPublishedRoutines('', first.nextCursor);
    expect(second.routines).toEqual(secondPage);
    expect(second.totalCount).toBe(36);
    expect(second.pageNumber).toBe(2);
    expect(second.pageCount).toBe(2);
    expect(second.nextCursor).toBeNull();
    const ids = [...first.routines, ...second.routines].map((routine) => routine.id);
    expect(ids).toEqual(PUBLIC_ROUTINE_ORDER);
    expect(new Set(ids).size).toBe(36);
  });

  it('returns identical ordering for repeated requests', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const first = await service.searchPublishedRoutines('');
    const second = await service.searchPublishedRoutines('');
    expect(second.routines).toEqual(first.routines);
  });

  it('applies the UUID tie-break after case-insensitive title ordering', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('sunrise flow');
    expect(result.routines.map((routine) => routine.id)).toEqual([
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    ]);
  });

  it('matches a case-insensitive title after trimming the query', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('  mOrNiNg MoBiLiTy  ');
    expect(result.routines).toEqual([publishedRoutine]);
    expect(result.totalCount).toBe(1);
    expect(result.nextCursor).toBeNull();
  });

  it('matches a case-insensitive channel display name', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('MOBILITY lab');
    const expected = orderedPublishedRoutines.filter(
      (routine) => routine.channel === SECOND_ROUTINE_CHANNEL,
    );
    expect(result.routines).toEqual(expected);
    expect(result.totalCount).toBe(12);
    expect(result.nextCursor).toBeNull();
  });

  it('returns every eligible routine for a whitespace-only query', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('   ');
    expect(result.routines).toEqual(firstPage);
    expect(result.totalCount).toBe(36);
  });

  it('excludes a source-unavailable routine from matching title results', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('morning');
    expect(result.routines.map((routine) => routine.id)).toEqual([
      '10000000-0000-4000-8000-000000000009',
      PUBLISHED_ROUTINE_ID,
    ]);
    expect(result.totalCount).toBe(2);
    expect(JSON.stringify(result)).not.toContain(UNAVAILABLE_ROUTINE_TITLE);
    expect(JSON.stringify(result)).not.toContain(UNAVAILABLE_ROUTINE_ID);
  });

  it('excludes an unpublished routine from matching title results', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('evening');
    expect(result.routines.map((routine) => routine.title)).toEqual(['Evening Unwind']);
    expect(result.totalCount).toBe(1);
    expect(JSON.stringify(result)).not.toContain(UNPUBLISHED_ROUTINE_TITLE);
  });

  it('excludes a draft routine from matching channel results', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('draft');
    expect(result.routines).toEqual([]);
    expect(result.totalCount).toBe(0);
    expect(JSON.stringify(result)).not.toContain(DRAFT_ROUTINE_TITLE);
    expect(JSON.stringify(result)).not.toContain(DRAFT_ROUTINE_CHANNEL);
  });

  it.each([
    ['%', '10000000-0000-4000-8000-000000000001'],
    ['_', '10000000-0000-4000-8000-000000000002'],
    ['\\', '10000000-0000-4000-8000-000000000004'],
  ])('treats %s as a literal character', async (query, expectedId) => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines(query);
    expect(result.routines.map((routine) => routine.id)).toEqual([expectedId]);
    expect(result.totalCount).toBe(1);
  });

  it.each(["' OR 1=1 --", '<script>alert(1)</script>'])(
    'treats %s as literal text rather than query syntax',
    async (query) => {
      const service = getCatalogService(TEST_DATABASE_URL);
      const result = await service.searchPublishedRoutines(query);
      expect(result.routines).toEqual([]);
      expect(result.totalCount).toBe(0);
      expect(result.nextCursor).toBeNull();
    },
  );

  it('handles an invalid cursor without a server failure', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', 'not-a-valid-cursor');
    expect(result.routines.length).toBeLessThanOrEqual(24);
  });

  it('reads the published routine detail by stable UUID', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const routine = await service.getPublishedRoutine(PUBLISHED_ROUTINE_ID);
    expectRoutineDetail(routine, publishedRoutineDetail);
  });

  it('returns null for the draft routine UUID', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const routine = await service.getPublishedRoutine(DRAFT_ROUTINE_ID);
    expect(routine).toBeNull();
  });

  it('returns null for the unpublished routine UUID', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const routine = await service.getPublishedRoutine(UNPUBLISHED_ROUTINE_ID);
    expect(routine).toBeNull();
  });

  it('keeps a published routine with an unavailable source at its stable UUID', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const routines = await service.listPublishedRoutines();
    expect(routines.map((routine) => routine.id)).not.toContain(UNAVAILABLE_ROUTINE_ID);
    const routine = await service.getPublishedRoutine(UNAVAILABLE_ROUTINE_ID);
    expectRoutineDetail(routine, unavailableRoutineDetail);
    expect(routine?.sourceStatus).toBe('unavailable');
    const data = await loadRoutinePage(service, UNAVAILABLE_ROUTINE_ID);
    expectRoutineDetail(data.routine, unavailableRoutineDetail);
    expect(data.routine.sourceStatus).toBe('unavailable');
  });

  it('reads the detail from the current database record', async () => {
    const databaseTitle = 'Database Mobility Reset';
    await updatePublishedTitle(databaseTitle);
    try {
      const service = getCatalogService(TEST_DATABASE_URL);
      const routine = await service.getPublishedRoutine(PUBLISHED_ROUTINE_ID);
      const data = await loadRoutinePage(service, PUBLISHED_ROUTINE_ID);
      expect(routine?.title).toBe(databaseTitle);
      expect(data.routine.title).toBe(databaseTitle);
    } finally {
      await updatePublishedTitle(PUBLISHED_ROUTINE_TITLE);
    }
  });
});

describe('body-focus filtering with real PostgreSQL', () => {
  it('includes the parent tag and every descendant when a parent body area is selected', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, { body: ['upper-body'] });
    const expectedIds = [
      '10000000-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000004',
      '10000000-0000-4000-8000-000000000013',
      PUBLISHED_ROUTINE_ID,
      '10000000-0000-4000-8000-000000000015',
      '10000000-0000-4000-8000-000000000019',
      '10000000-0000-4000-8000-000000000020',
      '10000000-0000-4000-8000-000000000021',
      '10000000-0000-4000-8000-000000000025',
    ];
    expect(result.routines).toEqual(expectedRoutines(expectedIds));
    expect(result.totalCount).toBe(9);
    expect(new Set(result.routines.map((routine) => routine.id)).size).toBe(9);
  });

  it('includes a grandchild, a child and the parent tag without duplicating a routine', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, { body: ['shoulders'] });
    const expectedIds = [
      '10000000-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000004',
      '10000000-0000-4000-8000-000000000013',
      '10000000-0000-4000-8000-000000000015',
      '10000000-0000-4000-8000-000000000020',
    ];
    expect(result.routines).toEqual(expectedRoutines(expectedIds));
    expect(result.totalCount).toBe(5);
    expect(
      result.routines.filter((routine) => routine.id === '10000000-0000-4000-8000-000000000015'),
    ).toHaveLength(1);
  });

  it('treats full body as an ordinary tag rather than a universal body match', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, { body: ['full-body'] });
    expect(result.routines).toEqual(expectedRoutines(['10000000-0000-4000-8000-000000000017']));
    expect(result.totalCount).toBe(1);
    expect(result.routines.map((routine) => routine.id)).not.toContain(
      '10000000-0000-4000-8000-000000000025',
    );
    expect(result.routines.map((routine) => routine.id)).not.toContain(
      '10000000-0000-4000-8000-000000000003',
    );
  });

  it('broadens the body facet with multiple selected values', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, {
      body: ['hips', 'upper-body'],
    });
    const expectedIds = [
      '10000000-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000002',
      '10000000-0000-4000-8000-000000000004',
      '10000000-0000-4000-8000-000000000005',
      '10000000-0000-4000-8000-000000000007',
      '10000000-0000-4000-8000-000000000008',
      '10000000-0000-4000-8000-000000000009',
      '10000000-0000-4000-8000-000000000010',
      '10000000-0000-4000-8000-000000000011',
      '10000000-0000-4000-8000-000000000013',
      PUBLISHED_ROUTINE_ID,
      '10000000-0000-4000-8000-000000000015',
      '10000000-0000-4000-8000-000000000019',
      '10000000-0000-4000-8000-000000000020',
      '10000000-0000-4000-8000-000000000021',
      '10000000-0000-4000-8000-000000000025',
    ];
    expect(result.routines).toEqual(expectedRoutines(expectedIds));
    expect(result.totalCount).toBe(16);
  });

  it('combines the body facet with the keyword search', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('morning', null, { body: ['hips'] });
    expect(result.routines).toEqual(expectedRoutines(['10000000-0000-4000-8000-000000000009']));
    expect(result.totalCount).toBe(1);
  });

  it('excludes a routine without body focus while body filtering is active', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const active = await service.searchPublishedRoutines('desk', null, { body: ['hips'] });
    expect(active.routines).toEqual([]);
    expect(active.totalCount).toBe(0);
    const cleared = await service.searchPublishedRoutines('desk', null, { body: [] });
    expect(cleared.routines).toEqual(expectedRoutines(['10000000-0000-4000-8000-000000000006']));
    expect(cleared.totalCount).toBe(1);
  });

  it('keeps the body facet subject to published and available visibility', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, { body: ['hips'] });
    const expectedIds = [
      '10000000-0000-4000-8000-000000000002',
      '10000000-0000-4000-8000-000000000005',
      '10000000-0000-4000-8000-000000000007',
      '10000000-0000-4000-8000-000000000008',
      '10000000-0000-4000-8000-000000000009',
      '10000000-0000-4000-8000-000000000010',
      '10000000-0000-4000-8000-000000000011',
    ];
    expect(result.routines).toEqual(expectedRoutines(expectedIds));
    expect(result.totalCount).toBe(7);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain(DRAFT_ROUTINE_ID);
    expect(serialized).not.toContain(UNAVAILABLE_ROUTINE_ID);
  });

  it('ignores an unknown body slug while applying the known selection', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, {
      body: ['not-a-body-tag', 'hips'],
    });
    const expectedIds = [
      '10000000-0000-4000-8000-000000000002',
      '10000000-0000-4000-8000-000000000005',
      '10000000-0000-4000-8000-000000000007',
      '10000000-0000-4000-8000-000000000008',
      '10000000-0000-4000-8000-000000000009',
      '10000000-0000-4000-8000-000000000010',
      '10000000-0000-4000-8000-000000000011',
    ];
    expect(result.routines).toEqual(expectedRoutines(expectedIds));
    expect(result.totalCount).toBe(7);
  });

  it('preserves the body filter through keyset pagination', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const bodyValues = ['full-body', 'upper-body', 'lower-body'];
    const first = await service.searchPublishedRoutines('', null, { body: bodyValues });
    expect(first.routines).toHaveLength(24);
    expect(first.totalCount).toBe(25);
    expect(first.pageCount).toBe(2);
    expect(first.nextCursor).not.toBeNull();
    const second = await service.searchPublishedRoutines('', first.nextCursor, {
      body: bodyValues,
    });
    expect(second.routines).toEqual(expectedRoutines(['10000000-0000-4000-8000-000000000026']));
    expect(second.totalCount).toBe(25);
    expect(second.pageNumber).toBe(2);
    expect(second.pageCount).toBe(2);
    expect(second.nextCursor).toBeNull();
  });

  it('provides filtered page data through the public page seam', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const data = await loadCatalogSearchPage(service, { query: '', body: ['full-body'] });
    expect(data.routines).toEqual(expectedRoutines(['10000000-0000-4000-8000-000000000017']));
    expect(data.totalCount).toBe(1);
    expect(data.query).toBe('');
    expect(data.queryError).toBeNull();
  });
});

describe('duration filtering with real PostgreSQL', () => {
  it.each<[string, string[]]>([
    ['under-10', [boundaryUnderTenId]],
    ['10-20', tenToTwentyExpectedIds],
    ['20-30', [boundaryTwentyId, boundaryJustUnderThirtyId]],
    ['30-45', [boundaryThirtyId, boundaryJustUnderFortyFiveId]],
    ['45-60', [boundaryFortyFiveId, boundaryJustUnderSixtyId]],
    ['60-plus', [boundarySixtyId]],
  ])(
    'returns exactly the published available routines in the %s range',
    async (rangeId, expectedIds) => {
      const service = getCatalogService(TEST_DATABASE_URL);
      const ids = await allIdsForDurationRange(service, rangeId);
      expect(ids).toEqual(expectedIds);
      const result = await service.searchPublishedRoutines('', null, { duration: [rangeId] });
      expect(result.totalCount).toBe(expectedIds.length);
    },
  );

  it.each<[string, string, string, string]>([
    ['under-10', '10-20', boundaryUnderTenId, boundaryTenId],
    ['10-20', '20-30', boundaryJustUnderTwentyId, boundaryTwentyId],
    ['20-30', '30-45', boundaryJustUnderThirtyId, boundaryThirtyId],
    ['30-45', '45-60', boundaryJustUnderFortyFiveId, boundaryFortyFiveId],
    ['45-60', '60-plus', boundaryJustUnderSixtyId, boundarySixtyId],
  ])(
    'keeps the %s and %s boundary routines in their own ranges',
    async (previousRangeId, nextRangeId, justBelowId, boundaryId) => {
      const service = getCatalogService(TEST_DATABASE_URL);
      const previousIds = await allIdsForDurationRange(service, previousRangeId);
      expect(previousIds).toContain(justBelowId);
      expect(previousIds).not.toContain(boundaryId);
      const nextIds = await allIdsForDurationRange(service, nextRangeId);
      expect(nextIds).toContain(boundaryId);
      expect(nextIds).not.toContain(justBelowId);
    },
  );

  it('broadens the duration facet with multiple selected values', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, {
      duration: ['20-30', '45-60'],
    });
    expect(result.routines).toEqual(
      expectedRoutines([
        boundaryTwentyId,
        boundaryJustUnderThirtyId,
        boundaryFortyFiveId,
        boundaryJustUnderSixtyId,
      ]),
    );
    expect(result.totalCount).toBe(4);
  });

  it('ignores an unknown duration id and does not apply the facet', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, { duration: ['not-a-range'] });
    expect(result.routines).toEqual(firstPage);
    expect(result.totalCount).toBe(36);
  });

  it('ignores an unknown duration id while applying the known selection', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, {
      duration: ['not-a-range', '60-plus'],
    });
    expect(result.routines).toEqual(expectedRoutines([boundarySixtyId]));
    expect(result.totalCount).toBe(1);
  });

  it('combines the duration facet with body focus', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, {
      duration: ['10-20'],
      body: ['upper-body'],
    });
    expect(result.routines).toEqual(
      expectedRoutines([
        '10000000-0000-4000-8000-000000000001',
        '10000000-0000-4000-8000-000000000004',
        '10000000-0000-4000-8000-000000000013',
        PUBLISHED_ROUTINE_ID,
        '10000000-0000-4000-8000-000000000015',
        '10000000-0000-4000-8000-000000000019',
        '10000000-0000-4000-8000-000000000020',
        '10000000-0000-4000-8000-000000000021',
        '10000000-0000-4000-8000-000000000025',
      ]),
    );
    expect(result.totalCount).toBe(9);
  });

  it('combines the duration facet with discipline', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, {
      duration: ['10-20'],
      discipline: [REVIEW_MOBILITY_TAG.slug],
    });
    expect(result.routines).toEqual(expectedRoutines(DISCIPLINE_ROUTINE_IDS.mobility));
    expect(result.totalCount).toBe(9);
  });

  it('combines the duration facet with experience level', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, {
      duration: ['10-20'],
      level: [REVIEW_BEGINNER_TAG.slug],
    });
    expect(result.routines).toEqual(expectedRoutines(EXPERIENCE_LEVEL_ROUTINE_IDS.beginner));
    expect(result.totalCount).toBe(9);
  });

  it('combines the duration facet with equipment', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, {
      duration: ['10-20'],
      equipment: [REVIEW_MAT_TAG.slug],
    });
    expect(result.routines).toEqual(expectedRoutines(EQUIPMENT_ROUTINE_IDS.mat));
    expect(result.totalCount).toBe(9);
  });

  it('combines the duration facet with the keyword query', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('Zzz Duration Boundary', null, {
      duration: ['20-30'],
    });
    expect(result.routines).toEqual(
      expectedRoutines([boundaryTwentyId, boundaryJustUnderThirtyId]),
    );
    expect(result.totalCount).toBe(2);
  });

  it('combines the duration facet with a channel', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const matching = await service.searchPublishedRoutines('', null, {
      duration: ['20-30'],
      channel: [BOUNDARY_CHANNEL_ID],
    });
    expect(matching.routines).toEqual(
      expectedRoutines([boundaryTwentyId, boundaryJustUnderThirtyId]),
    );
    expect(matching.totalCount).toBe(2);
    const excluded = await service.searchPublishedRoutines('', null, {
      duration: ['20-30'],
      channel: [CHANNEL_ID],
    });
    expect(excluded.routines).toEqual([]);
    expect(excluded.totalCount).toBe(0);
  });

  it('does not expose a draft or source-unavailable routine in a duration range', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, { duration: ['10-20'] });
    expect(result.totalCount).toBe(28);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain(DRAFT_ROUTINE_ID);
    expect(serialized).not.toContain(UNAVAILABLE_ROUTINE_ID);
  });

  it('normalizes duration through the page seam and returns it', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const data = await loadCatalogSearchPage(service, {
      duration: [' 60-plus ', '', '60-plus', 'not-a-range'],
    });
    expect(data.duration).toEqual(['60-plus']);
    expect(data.routines).toEqual(expectedRoutines([boundarySixtyId]));
    expect(data.totalCount).toBe(1);
  });

  it('returns normalized duration on the too-long early return', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const data = await loadCatalogSearchPage(service, {
      query: 'a'.repeat(SEARCH_QUERY_MAX_LENGTH + 1),
      duration: [' 20-30 ', '20-30', ''],
    });
    expect(data.queryError).toBe('too_long');
    expect(data.duration).toEqual(['20-30']);
    expect(data.routines).toEqual([]);
  });
});

describe('catalog facet filters with real PostgreSQL', () => {
  it.each<[string, string[]]>([
    [REVIEW_MOBILITY_TAG.slug, DISCIPLINE_ROUTINE_IDS.mobility],
    [YOGA_TAG.slug, DISCIPLINE_ROUTINE_IDS.yoga],
    [STRETCHING_TAG.slug, DISCIPLINE_ROUTINE_IDS.stretching],
    [COMBINATION_TAG.slug, DISCIPLINE_ROUTINE_IDS.combination],
  ])('returns only routines carrying the discipline %s', async (slug, expectedIds) => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, { discipline: [slug] });
    expect(result.routines).toEqual(expectedRoutines(publicOrder(expectedIds)));
    expect(result.totalCount).toBe(expectedIds.length);
  });

  it.each<[string, string[]]>([
    [REVIEW_BEGINNER_TAG.slug, EXPERIENCE_LEVEL_ROUTINE_IDS.beginner],
    [INTERMEDIATE_TAG.slug, EXPERIENCE_LEVEL_ROUTINE_IDS.intermediate],
    ['advanced', EXPERIENCE_LEVEL_ROUTINE_IDS.advanced],
  ])('returns only routines carrying the experience level %s', async (slug, expectedIds) => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, { level: [slug] });
    expect(result.routines).toEqual(expectedRoutines(publicOrder(expectedIds)));
    expect(result.totalCount).toBe(expectedIds.length);
  });

  it.each<[string, string[]]>([
    [REVIEW_MAT_TAG.slug, EQUIPMENT_ROUTINE_IDS.mat],
    [BLOCKS_TAG.slug, EQUIPMENT_ROUTINE_IDS.blocks],
    ['strap', EQUIPMENT_ROUTINE_IDS.strap],
  ])('returns only routines carrying the equipment %s', async (slug, expectedIds) => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, { equipment: [slug] });
    expect(result.routines).toEqual(expectedRoutines(publicOrder(expectedIds)));
    expect(result.totalCount).toBe(expectedIds.length);
  });

  it.each<[string, number]>([
    [CHANNEL_ID, 14],
    [SECOND_CHANNEL_ID, 12],
    [BOUNDARY_CHANNEL_ID, 10],
  ])(
    'returns only published available routines from channel %s',
    async (channelId, expectedCount) => {
      const service = getCatalogService(TEST_DATABASE_URL);
      const expectedIds = PUBLIC_ROUTINE_ORDER.filter(
        (id) => publishedById.get(id)?.channelId === channelId,
      );
      expect(expectedIds).toHaveLength(expectedCount);
      const result = await service.searchPublishedRoutines('', null, { channel: [channelId] });
      expect(result.routines).toEqual(expectedRoutines(expectedIds));
      expect(result.totalCount).toBe(expectedCount);
    },
  );

  it('broadens the discipline facet with multiple selected values', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, {
      discipline: [YOGA_TAG.slug, COMBINATION_TAG.slug],
    });
    const expectedIds = publicOrder([
      ...DISCIPLINE_ROUTINE_IDS.yoga,
      ...DISCIPLINE_ROUTINE_IDS.combination,
    ]);
    expect(result.routines).toEqual(expectedRoutines(expectedIds));
    expect(result.totalCount).toBe(11);
  });

  it('broadens the experience level facet with multiple selected values', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, {
      level: [REVIEW_BEGINNER_TAG.slug, 'advanced'],
    });
    const expectedIds = publicOrder([
      ...EXPERIENCE_LEVEL_ROUTINE_IDS.beginner,
      ...EXPERIENCE_LEVEL_ROUTINE_IDS.advanced,
    ]);
    expect(result.routines).toEqual(expectedRoutines(expectedIds));
    expect(result.totalCount).toBe(17);
  });

  it('broadens the equipment facet with multiple selected values', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, {
      equipment: [REVIEW_MAT_TAG.slug, 'strap'],
    });
    const expectedIds = publicOrder([...EQUIPMENT_ROUTINE_IDS.mat, ...EQUIPMENT_ROUTINE_IDS.strap]);
    expect(result.routines).toEqual(expectedRoutines(expectedIds));
    expect(result.totalCount).toBe(16);
  });

  it('combines discipline, experience level and equipment conjunctively', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, {
      discipline: [YOGA_TAG.slug],
      level: [INTERMEDIATE_TAG.slug],
      equipment: [BLOCKS_TAG.slug],
    });
    const expectedIds = [
      '10000000-0000-4000-8000-000000000010',
      '10000000-0000-4000-8000-000000000011',
      '10000000-0000-4000-8000-000000000012',
      '10000000-0000-4000-8000-000000000013',
    ];
    expect(result.routines).toEqual(expectedRoutines(expectedIds));
    expect(result.totalCount).toBe(4);
  });

  it('combines facet filters with the keyword search', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('stretch', null, {
      discipline: [YOGA_TAG.slug],
      level: [INTERMEDIATE_TAG.slug],
      equipment: [BLOCKS_TAG.slug],
    });
    expect(result.routines).toEqual(expectedRoutines(['10000000-0000-4000-8000-000000000013']));
    expect(result.totalCount).toBe(1);
  });

  it('combines body focus with a discipline filter', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, {
      body: ['hips'],
      discipline: [YOGA_TAG.slug],
    });
    expect(result.routines).toEqual(
      expectedRoutines([
        '10000000-0000-4000-8000-000000000010',
        '10000000-0000-4000-8000-000000000011',
      ]),
    );
    expect(result.totalCount).toBe(2);
  });

  it('combines a channel with a discipline filter', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, {
      channel: [SECOND_CHANNEL_ID],
      discipline: [YOGA_TAG.slug],
    });
    expect(result.routines).toEqual(expectedRoutines(['10000000-0000-4000-8000-000000000015']));
    expect(result.totalCount).toBe(1);
  });

  it.each<[string, CatalogSearchFilters, string[]]>([
    ['discipline', { discipline: [REVIEW_MOBILITY_TAG.slug] }, DISCIPLINE_ROUTINE_IDS.mobility],
    [
      'experience level',
      { level: [REVIEW_BEGINNER_TAG.slug] },
      EXPERIENCE_LEVEL_ROUTINE_IDS.beginner,
    ],
    ['equipment', { equipment: [REVIEW_MAT_TAG.slug] }, EQUIPMENT_ROUTINE_IDS.mat],
  ])(
    'keeps the %s facet subject to published and available visibility',
    async (_, filters, expectedIds) => {
      const service = getCatalogService(TEST_DATABASE_URL);
      const result = await service.searchPublishedRoutines('', null, filters);
      expect(result.routines).toEqual(expectedRoutines(publicOrder(expectedIds)));
      expect(result.totalCount).toBe(expectedIds.length);
      const serialized = JSON.stringify(result);
      for (const routine of NON_PUBLIC_ROUTINES) {
        expect(serialized).not.toContain(routine.id);
        expect(serialized).not.toContain(routine.title);
      }
    },
  );

  it('keeps the channel facet subject to published and available visibility', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const draft = await service.searchPublishedRoutines('', null, { channel: [DRAFT_CHANNEL_ID] });
    expect(draft.routines).toEqual([]);
    expect(draft.totalCount).toBe(0);
    const unavailable = await service.searchPublishedRoutines('', null, {
      channel: [UNAVAILABLE_CHANNEL_ID],
    });
    expect(unavailable.routines).toEqual([]);
    expect(unavailable.totalCount).toBe(0);
    const published = await service.searchPublishedRoutines('', null, { channel: [CHANNEL_ID] });
    expect(published.totalCount).toBe(14);
    const serialized = JSON.stringify(published);
    for (const routine of NON_PUBLIC_ROUTINES) {
      expect(serialized).not.toContain(routine.id);
      expect(serialized).not.toContain(routine.title);
    }
  });

  const unknownFacetCases: Array<{
    label: string;
    mixed: CatalogSearchFilters;
    unknownOnly: CatalogSearchFilters;
    expectedIds: string[];
  }> = [
    {
      label: 'discipline',
      mixed: { discipline: [HIPS_TAG.slug, 'not-a-discipline', REVIEW_MOBILITY_TAG.slug] },
      unknownOnly: { discipline: [HIPS_TAG.slug, 'not-a-discipline'] },
      expectedIds: DISCIPLINE_ROUTINE_IDS.mobility,
    },
    {
      label: 'experience level',
      mixed: { level: [FULL_BODY_TAG.slug, 'not-a-level', REVIEW_BEGINNER_TAG.slug] },
      unknownOnly: { level: [FULL_BODY_TAG.slug, 'not-a-level'] },
      expectedIds: EXPERIENCE_LEVEL_ROUTINE_IDS.beginner,
    },
    {
      label: 'equipment',
      mixed: { equipment: [YOGA_TAG.slug, 'not-an-equipment', REVIEW_MAT_TAG.slug] },
      unknownOnly: { equipment: [YOGA_TAG.slug, 'not-an-equipment'] },
      expectedIds: EQUIPMENT_ROUTINE_IDS.mat,
    },
  ];

  it.each(unknownFacetCases)(
    'ignores a non-$label slug while applying a known selection',
    async ({ mixed, unknownOnly, expectedIds }) => {
      const service = getCatalogService(TEST_DATABASE_URL);
      const known = await service.searchPublishedRoutines('', null, mixed);
      expect(known.routines).toEqual(expectedRoutines(publicOrder(expectedIds)));
      expect(known.totalCount).toBe(expectedIds.length);
      const ignored = await service.searchPublishedRoutines('', null, unknownOnly);
      expect(ignored.routines).toEqual(firstPage);
      expect(ignored.totalCount).toBe(36);
    },
  );

  it('ignores invalid and unknown channel ids', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const unknownOnly = await service.searchPublishedRoutines('', null, {
      channel: ['not-a-channel', randomUUID()],
    });
    expect(unknownOnly.routines).toEqual(firstPage);
    expect(unknownOnly.totalCount).toBe(36);
    const mixed = await service.searchPublishedRoutines('', null, {
      channel: [randomUUID(), CHANNEL_ID],
    });
    const expectedIds = PUBLIC_ROUTINE_ORDER.filter(
      (id) => publishedById.get(id)?.channelId === CHANNEL_ID,
    );
    expect(mixed.routines).toEqual(expectedRoutines(expectedIds));
    expect(mixed.totalCount).toBe(14);
  });

  it.each<[string, CatalogSearchFilters]>([
    ['discipline', { discipline: [REVIEW_MOBILITY_TAG.slug] }],
    ['experience level', { level: [REVIEW_BEGINNER_TAG.slug] }],
    ['equipment', { equipment: [REVIEW_MAT_TAG.slug] }],
  ])(
    'excludes a routine without %s while active and returns it when cleared',
    async (_, filters) => {
      const service = getCatalogService(TEST_DATABASE_URL);
      const active = await service.searchPublishedRoutines('Wind-Down Stretch', null, filters);
      expect(active.routines).toEqual([]);
      expect(active.totalCount).toBe(0);
      const cleared = await service.searchPublishedRoutines('Wind-Down Stretch', null, {});
      expect(cleared.routines.map((routine) => routine.id)).toEqual([UNSPECIFIED_FACET_ROUTINE_ID]);
      expect(cleared.totalCount).toBe(1);
    },
  );

  it('lists only channels with a published available routine in name order', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const options = await service.listChannelOptions();
    expect(options).toEqual([
      { id: BOUNDARY_CHANNEL_ID, displayName: 'Boundary Range Studio' },
      { id: CHANNEL_ID, displayName: PUBLISHED_ROUTINE_CHANNEL },
      { id: SECOND_CHANNEL_ID, displayName: SECOND_ROUTINE_CHANNEL },
    ]);
  });

  it('orders channel options case-insensitively and breaks ties by id', async () => {
    const suffix = randomUUID();
    const displayName = `aaa Lowercase Tie ${suffix}`;
    const channelIds = [randomUUID(), randomUUID()].sort();
    const routineIds = channelIds.map(() => randomUUID());
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      for (let index = 0; index < channelIds.length; index += 1) {
        await pool.query(
          'INSERT INTO channels (id, youtube_channel_id, display_name) VALUES ($1, $2, $3)',
          [channelIds[index], `UC-${randomUUID()}`, displayName],
        );
        await pool.query(
          `INSERT INTO routines
             (id, youtube_video_id, channel_id, title, duration_seconds, status, source_status)
           VALUES ($1, $2, $3, $4, $5, 'published', 'available')`,
          [
            routineIds[index],
            `video-${randomUUID()}`,
            channelIds[index],
            `Tie Break Routine ${suffix} ${index}`,
            600,
          ],
        );
      }
      const service = getCatalogService(TEST_DATABASE_URL);
      const options = await service.listChannelOptions();
      const matching = options.filter((option) => option.displayName === displayName);
      expect(matching).toEqual(channelIds.map((id) => ({ id, displayName })));
      expect(options[0]).toEqual({ id: channelIds[0], displayName });
      const lowerNames = options.map((option) => option.displayName.toLowerCase());
      expect(lowerNames).toEqual([...lowerNames].sort());
    } finally {
      await pool.query('DELETE FROM routines WHERE id = ANY($1::uuid[])', [routineIds]);
      await pool.query('DELETE FROM channels WHERE id = ANY($1::uuid[])', [channelIds]);
      await pool.end();
    }
  });

  it('returns the normalised facet selections from the page seam', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const data = await loadCatalogSearchPage(service, {
      query: '   ',
      body: [' hips ', '', 'hips'],
      discipline: [' yoga ', '   ', 'yoga'],
      level: [' intermediate ', 'intermediate'],
      equipment: [' blocks ', ''],
      channel: [` ${CHANNEL_ID} `, CHANNEL_ID],
    });
    expect(data.query).toBe('');
    expect(data.queryError).toBeNull();
    expect(data.body).toEqual(['hips']);
    expect(data.discipline).toEqual(['yoga']);
    expect(data.level).toEqual(['intermediate']);
    expect(data.equipment).toEqual(['blocks']);
    expect(data.channel).toEqual([CHANNEL_ID]);
    expect(data.routines).toEqual(
      expectedRoutines([
        '10000000-0000-4000-8000-000000000010',
        '10000000-0000-4000-8000-000000000011',
      ]),
    );
    expect(data.totalCount).toBe(2);
  });
});

describe('public page data with real PostgreSQL', () => {
  it('provides the catalog page data', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const data = await loadCatalogPage(service);
    expect(data).toEqual({ routines: orderedPublishedRoutines });
  });

  it('provides the first search page with count and position', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const data = await loadCatalogSearchPage(service, { query: '' });
    expect(data.routines).toEqual(firstPage);
    expect(data.query).toBe('');
    expect(data.queryError).toBeNull();
    expect(data.totalCount).toBe(36);
    expect(data.pageNumber).toBe(1);
    expect(data.pageCount).toBe(2);
    expect(data.nextCursor).not.toBeNull();
  });

  it('follows the returned cursor to the final search page', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const first = await loadCatalogSearchPage(service, {});
    const second = await loadCatalogSearchPage(service, { cursor: first.nextCursor });
    expect(second.routines).toEqual(secondPage);
    expect(second.pageNumber).toBe(2);
    expect(second.pageCount).toBe(2);
    expect(second.nextCursor).toBeNull();
  });

  it('trims the query before searching', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const data = await loadCatalogSearchPage(service, { query: '  quick full body  ' });
    expect(data.query).toBe('quick full body');
    expect(data.queryError).toBeNull();
    expect(data.routines.map((routine) => routine.title)).toEqual(['Quick Full Body']);
  });

  it('rejects an over-limit query before calling the search service', async () => {
    let searchCalls = 0;
    const recordingService: CatalogService = {
      async listPublishedRoutines() {
        return [];
      },
      async searchPublishedRoutines() {
        searchCalls += 1;
        return emptySearchResult;
      },
      async listChannelOptions() {
        return [];
      },
      async getPublishedRoutine() {
        return null;
      },
    };
    const data = await loadCatalogSearchPage(recordingService, {
      query: 'a'.repeat(SEARCH_QUERY_MAX_LENGTH + 1),
    });
    expect(data.query).toBe('a'.repeat(SEARCH_QUERY_MAX_LENGTH + 1));
    expect(data.queryError).toBe('too_long');
    expect(data.routines).toEqual([]);
    expect(data.totalCount).toBe(0);
    expect(data.nextCursor).toBeNull();
    expect(searchCalls).toBe(0);
  });

  it('accepts a query at the maximum length', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const data = await loadCatalogSearchPage(service, {
      query: 'a'.repeat(SEARCH_QUERY_MAX_LENGTH),
    });
    expect(data.queryError).toBeNull();
    expect(data.routines).toEqual([]);
  });

  it('provides the detail page data with video identity and editorial tags', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const data = await loadRoutinePage(service, PUBLISHED_ROUTINE_ID);
    expectRoutineDetail(data.routine, publishedRoutineDetail);
    expect(data.routine.youtubeVideoId).toBe(PUBLISHED_YOUTUBE_ID);
    expect(data.routine.tags.map((tag) => tag.kind).sort()).toEqual([
      'body_focus',
      'discipline',
      'equipment',
      'experience_level',
    ]);
  });

  it('returns a 404 without editorial metadata for the draft routine', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    let failure: unknown = undefined;
    try {
      const result = await loadRoutinePage(service, DRAFT_ROUTINE_ID);
      failure = result;
    } catch (caught) {
      failure = caught;
    }
    expect(failure).toMatchObject({ status: 404 });
    expect(JSON.stringify(failure)).not.toContain(DRAFT_ROUTINE_TITLE);
    expect(JSON.stringify(failure)).not.toContain(DRAFT_ROUTINE_CHANNEL);
    expect(JSON.stringify(failure)).not.toContain(String(DRAFT_ROUTINE_DURATION_SECONDS));
  });

  it('provides video identity and every editorial tag for the source-unavailable detail', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const data = await loadRoutinePage(service, UNAVAILABLE_ROUTINE_ID);
    expectRoutineDetail(data.routine, unavailableRoutineDetail);
    expect(data.routine.youtubeVideoId).toBe(UNAVAILABLE_YOUTUBE_ID);
    expect(data.routine.tags.map((tag) => tag.name).sort()).toEqual([
      'Beginner',
      'Hips',
      'Mat',
      'Mobility',
    ]);
  });

  it('keeps the catalog list projection free of detail-only playback fields', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const routines = await service.listPublishedRoutines();
    expect(Object.keys(routines[0]).sort()).toEqual([
      'channel',
      'durationSeconds',
      'id',
      'sourceStatus',
      'title',
    ]);
    expect(routines[0]).not.toHaveProperty('youtubeVideoId');
    expect(routines[0]).not.toHaveProperty('tags');
  });
});

describe('catalog failure mapping', () => {
  it('reports the catalog as unavailable when PostgreSQL is unreachable', async () => {
    const attempt = async () => {
      return getCatalogService(unreachableDatabaseUrl).listPublishedRoutines();
    };
    await expect(attempt()).rejects.toBeInstanceOf(CatalogUnavailableError);
  });

  it('maps an unavailable database on catalog browse to a 503', async () => {
    const result = loadCatalogPage(unavailableService);
    await expect(result).rejects.toMatchObject({ status: 503 });
  });

  it('maps an unavailable database on catalog search to a retryable 503 without results', async () => {
    let failure: unknown = undefined;
    try {
      await loadCatalogSearchPage(unavailableService, { query: 'morning' });
    } catch (caught) {
      failure = caught;
    }
    expect(failure).toMatchObject({ status: 503 });
    expect(JSON.stringify(failure)).not.toContain(PUBLISHED_ROUTINE_TITLE);
    expect(JSON.stringify(failure)).not.toContain(PUBLISHED_ROUTINE_CHANNEL);
  });

  it('maps an unavailable database on routine detail to a 503', async () => {
    const result = loadRoutinePage(unavailableService, PUBLISHED_ROUTINE_ID);
    await expect(result).rejects.toMatchObject({ status: 503 });
  });
});
