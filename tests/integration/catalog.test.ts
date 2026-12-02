import pg from 'pg';
import { describe, expect, it } from 'vitest';
import {
  DRAFT_ROUTINE_CHANNEL,
  DRAFT_ROUTINE_DURATION_SECONDS,
  DRAFT_ROUTINE_ID,
  DRAFT_ROUTINE_TITLE,
  PUBLISHED_ROUTINE_CHANNEL,
  PUBLISHED_ROUTINE_DURATION_SECONDS,
  PUBLISHED_ROUTINE_ID,
  PUBLISHED_ROUTINE_TITLE,
} from '../../src/lib/catalog-fixture';
import {
  CatalogUnavailableError,
  getCatalogService,
  type CatalogService,
} from '../../src/lib/server/catalog';
import { loadCatalogPage, loadRoutinePage } from '../../src/lib/server/catalog-page';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const unreachableDatabaseUrl = 'postgres://freeflow:freeflow@127.0.0.1:1/freeflow';

const publishedRoutine = {
  id: PUBLISHED_ROUTINE_ID,
  title: PUBLISHED_ROUTINE_TITLE,
  channel: PUBLISHED_ROUTINE_CHANNEL,
  durationSeconds: PUBLISHED_ROUTINE_DURATION_SECONDS,
};

const unavailableRoutineId = '55555555-5555-4555-8555-555555555555';
const unavailableChannelId = '66666666-6666-4666-8666-666666666666';
const unavailableChannelYoutubeId = 'UC-synthetic-unavailable-channel';
const unavailableYoutubeId = 'synthetic-unavailable-video';

const unavailableRoutine = {
  id: unavailableRoutineId,
  title: 'Archived Source Mobility Reset',
  channel: 'Free Flow Archive',
  durationSeconds: 611,
};

async function insertPublishedUnavailableRoutine(): Promise<void> {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  try {
    await pool.query(
      'INSERT INTO channels (id, youtube_channel_id, display_name) VALUES ($1, $2, $3)',
      [unavailableChannelId, unavailableChannelYoutubeId, unavailableRoutine.channel],
    );
    await pool.query(
      'INSERT INTO routines (id, youtube_video_id, channel_id, title, duration_seconds, status, source_status) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [
        unavailableRoutineId,
        unavailableYoutubeId,
        unavailableChannelId,
        unavailableRoutine.title,
        unavailableRoutine.durationSeconds,
        'published',
        'unavailable',
      ],
    );
  } finally {
    await pool.end();
  }
}

async function removePublishedUnavailableRoutine(): Promise<void> {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  try {
    await pool.query('DELETE FROM routines WHERE id = $1', [unavailableRoutineId]);
    await pool.query('DELETE FROM channels WHERE id = $1', [unavailableChannelId]);
  } finally {
    await pool.end();
  }
}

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
  async getPublishedRoutine() {
    throw new CatalogUnavailableError();
  },
};

describe('catalog service with real PostgreSQL', () => {
  it('lists only the published routine with exact values', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const routines = await service.listPublishedRoutines();
    expect(routines).toEqual([publishedRoutine]);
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
    await insertPublishedUnavailableRoutine();
    try {
      const service = getCatalogService(TEST_DATABASE_URL);
      const routines = await service.listPublishedRoutines();
      expect(routines).toEqual([publishedRoutine]);
      const routine = await service.getPublishedRoutine(unavailableRoutineId);
      expect(routine).toEqual(unavailableRoutine);
      const data = await loadRoutinePage(service, unavailableRoutineId);
      expect(data).toEqual({ routine: unavailableRoutine });
    } finally {
      await removePublishedUnavailableRoutine();
    }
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

describe('public page data with real PostgreSQL', () => {
  it('provides the catalog page data', async () => {
    const service = getCatalogService(TEST_DATABASE_URL);
    const data = await loadCatalogPage(service);
    expect(data).toEqual({ routines: [publishedRoutine] });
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

  it('maps an unavailable database on routine detail to a 503', async () => {
    const result = loadRoutinePage(unavailableService, PUBLISHED_ROUTINE_ID);
    await expect(result).rejects.toMatchObject({ status: 503 });
  });
});
