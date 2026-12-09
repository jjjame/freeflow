import pg from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { SEEDED_CHANNELS, SEEDED_ROUTINES } from '../../src/lib/catalog-fixture';
import { seedCatalog } from '../../src/lib/server/db/seed';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const originalNodeEnv = process.env.NODE_ENV;
const guardDatabaseUrl = 'postgres://freeflow:guard-secret-marker@127.0.0.1:1/freeflow';
const seededChannelIds = SEEDED_CHANNELS.map((channel) => channel.id);
const seededRoutineIds = SEEDED_ROUTINES.map((routine) => routine.id);
const seededChannelCount = SEEDED_CHANNELS.length;
const seededRoutineCount = SEEDED_ROUTINES.length;

async function seededCatalogCounts(): Promise<{ channels: number; routines: number }> {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  try {
    const channels = await pool.query<{ count: string }>(
      'SELECT count(*) FROM channels WHERE id = ANY($1::uuid[])',
      [seededChannelIds],
    );
    const routines = await pool.query<{ count: string }>(
      'SELECT count(*) FROM routines WHERE id = ANY($1::uuid[])',
      [seededRoutineIds],
    );
    return {
      channels: Number(channels.rows[0].count),
      routines: Number(routines.rows[0].count),
    };
  } finally {
    await pool.end();
  }
}

async function captureRejection(operation: Promise<unknown>): Promise<Error> {
  try {
    await operation;
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
  throw new Error('Expected seeding to reject');
}

afterEach(() => {
  if (originalNodeEnv === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = originalNodeEnv;
  }
});

describe('seed guard', () => {
  it.each(['production', 'staging', 'preview', 'qa'])(
    'refuses to seed when NODE_ENV is %s before connecting',
    async (environment) => {
      process.env.NODE_ENV = environment;
      const started = performance.now();
      const error = await captureRejection(seedCatalog(guardDatabaseUrl));
      const elapsed = performance.now() - started;

      expect(error.message).toContain('NODE_ENV');
      expect(error.message).not.toContain('guard-secret-marker');
      expect(error.message).not.toContain(guardDatabaseUrl);
      expect(error.message).not.toMatch(/ECONNREFUSED|timeout expired/i);
      expect(elapsed).toBeLessThan(1000);
    },
  );

  it('refuses to seed when NODE_ENV is unset before connecting', async () => {
    delete process.env.NODE_ENV;
    const unsetGuardDatabaseUrl = 'postgres://freeflow:unset-secret-marker@127.0.0.1:1/freeflow';
    const started = performance.now();
    const error = await captureRejection(seedCatalog(unsetGuardDatabaseUrl));
    const elapsed = performance.now() - started;

    expect(error.message).toContain('NODE_ENV');
    expect(error.message).not.toContain('unset-secret-marker');
    expect(error.message).not.toContain(unsetGuardDatabaseUrl);
    expect(error.message).not.toMatch(/ECONNREFUSED|timeout expired/i);
    expect(elapsed).toBeLessThan(1000);
  });

  it('keeps test seeding idempotent', async () => {
    process.env.NODE_ENV = 'test';
    const before = await seededCatalogCounts();
    expect(before).toEqual({ channels: seededChannelCount, routines: seededRoutineCount });

    await seedCatalog(TEST_DATABASE_URL);
    await seedCatalog(TEST_DATABASE_URL);

    expect(await seededCatalogCounts()).toEqual(before);
  });

  it('keeps local seeding idempotent when NODE_ENV is development', async () => {
    process.env.NODE_ENV = 'development';
    const before = await seededCatalogCounts();
    expect(before).toEqual({ channels: seededChannelCount, routines: seededRoutineCount });

    await seedCatalog(TEST_DATABASE_URL);
    await seedCatalog(TEST_DATABASE_URL);

    expect(await seededCatalogCounts()).toEqual(before);
  });
});
