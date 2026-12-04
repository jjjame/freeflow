import pg from 'pg';
import { describe, expect, it } from 'vitest';
import {
  DRAFT_ROUTINE_CHANNEL,
  DRAFT_ROUTINE_DURATION_SECONDS,
  DRAFT_ROUTINE_ID,
  DRAFT_ROUTINE_TITLE,
  NON_PUBLIC_ROUTINES,
  PUBLIC_ROUTINE_ORDER,
  PUBLISHED_ROUTINE_CHANNEL,
  PUBLISHED_ROUTINE_ID,
  PUBLISHED_ROUTINE_TITLE,
  PUBLISHED_ROUTINES,
  SECOND_ROUTINE_CHANNEL,
  UNAVAILABLE_ROUTINE_ID,
  UNAVAILABLE_ROUTINE_TITLE,
  UNPUBLISHED_ROUTINE_TITLE,
  type CatalogFixtureRoutine,
} from '../../src/lib/catalog-fixture';
import {
  SEARCH_QUERY_MAX_LENGTH,
  type CatalogRoutine,
  type CatalogSearchResult,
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
  };
}

const publishedById = new Map(PUBLISHED_ROUTINES.map((routine) => [routine.id, routine]));

const orderedPublishedRoutines = PUBLIC_ROUTINE_ORDER.map((id) =>
  catalogRoutine(publishedById.get(id) as CatalogFixtureRoutine),
);

const firstPage = orderedPublishedRoutines.slice(0, 24);
const secondPage = orderedPublishedRoutines.slice(24);

const publishedRoutine = catalogRoutine(
  publishedById.get(PUBLISHED_ROUTINE_ID) as CatalogFixtureRoutine,
);

function expectedRoutines(ids: string[]): CatalogRoutine[] {
  return ids.map((id) => catalogRoutine(publishedById.get(id) as CatalogFixtureRoutine));
}

const unavailableRoutine = catalogRoutine(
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
    expect(result.totalCount).toBe(26);
    expect(result.pageNumber).toBe(1);
    expect(result.pageCount).toBe(2);
    expect(result.nextCursor).not.toBeNull();
  });

  it('reaches every eligible routine exactly once across keyset pages', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const first = await service.searchPublishedRoutines('');
    const second = await service.searchPublishedRoutines('', first.nextCursor);
    expect(second.routines).toEqual(secondPage);
    expect(second.totalCount).toBe(26);
    expect(second.pageNumber).toBe(2);
    expect(second.pageCount).toBe(2);
    expect(second.nextCursor).toBeNull();
    const ids = [...first.routines, ...second.routines].map((routine) => routine.id);
    expect(ids).toEqual(PUBLIC_ROUTINE_ORDER);
    expect(new Set(ids).size).toBe(26);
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
    expect(result.totalCount).toBe(26);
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

  it('reads the published routine by stable UUID', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const routine = await service.getPublishedRoutine(PUBLISHED_ROUTINE_ID);
    expect(routine).toEqual(publishedRoutine);
  });

  it('returns null for the draft routine UUID', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const routine = await service.getPublishedRoutine(DRAFT_ROUTINE_ID);
    expect(routine).toBeNull();
  });

  it('keeps a published routine with an unavailable source at its stable UUID', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const routines = await service.listPublishedRoutines();
    expect(routines.map((routine) => routine.id)).not.toContain(UNAVAILABLE_ROUTINE_ID);
    const routine = await service.getPublishedRoutine(UNAVAILABLE_ROUTINE_ID);
    expect(routine).toEqual(unavailableRoutine);
    const data = await loadRoutinePage(service, UNAVAILABLE_ROUTINE_ID);
    expect(data).toEqual({ routine: unavailableRoutine });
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
    const result = await service.searchPublishedRoutines('', null, ['upper-body']);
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
    const result = await service.searchPublishedRoutines('', null, ['shoulders']);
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
      result.routines.filter(
        (routine) => routine.id === '10000000-0000-4000-8000-000000000015',
      ),
    ).toHaveLength(1);
  });

  it('treats full body as an ordinary tag rather than a universal body match', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, ['full-body']);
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
    const result = await service.searchPublishedRoutines('', null, ['hips', 'upper-body']);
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
    const result = await service.searchPublishedRoutines('morning', null, ['hips']);
    expect(result.routines).toEqual(
      expectedRoutines(['10000000-0000-4000-8000-000000000009']),
    );
    expect(result.totalCount).toBe(1);
  });

  it('excludes a routine without body focus while body filtering is active', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const active = await service.searchPublishedRoutines('desk', null, ['hips']);
    expect(active.routines).toEqual([]);
    expect(active.totalCount).toBe(0);
    const cleared = await service.searchPublishedRoutines('desk', null, []);
    expect(cleared.routines).toEqual(
      expectedRoutines(['10000000-0000-4000-8000-000000000006']),
    );
    expect(cleared.totalCount).toBe(1);
  });

  it('keeps the body facet subject to published and available visibility', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const result = await service.searchPublishedRoutines('', null, ['hips']);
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
    const result = await service.searchPublishedRoutines('', null, ['not-a-body-tag', 'hips']);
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
    const first = await service.searchPublishedRoutines('', null, bodyValues);
    expect(first.routines).toHaveLength(24);
    expect(first.totalCount).toBe(25);
    expect(first.pageCount).toBe(2);
    expect(first.nextCursor).not.toBeNull();
    const second = await service.searchPublishedRoutines('', first.nextCursor, bodyValues);
    expect(second.routines).toEqual(
      expectedRoutines(['10000000-0000-4000-8000-000000000026']),
    );
    expect(second.totalCount).toBe(25);
    expect(second.pageNumber).toBe(2);
    expect(second.pageCount).toBe(2);
    expect(second.nextCursor).toBeNull();
  });

  it('provides filtered page data through the public page seam', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const data = await loadCatalogSearchPage(service, {
      query: '',
      body: ['full-body'],
    });
    expect(data.routines).toEqual(
      expectedRoutines(['10000000-0000-4000-8000-000000000017']),
    );
    expect(data.totalCount).toBe(1);
    expect(data.query).toBe('');
    expect(data.queryError).toBeNull();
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
    expect(data.totalCount).toBe(26);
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

  it('provides the detail page data', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const data = await loadRoutinePage(service, PUBLISHED_ROUTINE_ID);
    expect(data).toEqual({ routine: publishedRoutine });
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
