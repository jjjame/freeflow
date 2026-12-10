import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkMigrationReadiness, readAppliedRevision } from '../../src/lib/server/db/revision';
import { TEST_DATABASE_URL } from '../fixtures/database';

const journal = JSON.parse(
  readFileSync(new URL('../../drizzle/meta/_journal.json', import.meta.url), 'utf8'),
) as { entries: Array<{ when: number }> };
const appliedRevision = Math.max(...journal.entries.map((entry) => entry.when));
const unreachableDatabaseUrl = 'postgres://freeflow:freeflow@127.0.0.1:1/freeflow';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('migration revision readiness', () => {
  it('reads the applied revision from the migrated database', async () => {
    await expect(readAppliedRevision(TEST_DATABASE_URL)).resolves.toBe(appliedRevision);
  });

  it('is ready when the applied revision equals the expected revision', async () => {
    await expect(readAppliedRevision(TEST_DATABASE_URL)).resolves.toBe(appliedRevision);
    await expect(checkMigrationReadiness(TEST_DATABASE_URL, appliedRevision)).resolves.toEqual({
      ready: true,
      expectedRevision: appliedRevision,
      appliedRevision,
    });
  });

  it('is ready when the applied revision is ahead of the expected revision', async () => {
    const expectedRevision = appliedRevision - 1;

    await expect(checkMigrationReadiness(TEST_DATABASE_URL, expectedRevision)).resolves.toEqual({
      ready: true,
      expectedRevision,
      appliedRevision,
    });
  });

  it('is not ready when the applied revision is behind the expected revision', async () => {
    const expectedRevision = appliedRevision + 1;

    await expect(checkMigrationReadiness(TEST_DATABASE_URL, expectedRevision)).resolves.toEqual({
      ready: false,
      expectedRevision,
      appliedRevision,
    });
  });

  it('is not ready and logs the failure when the database is unreachable', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await checkMigrationReadiness(unreachableDatabaseUrl, appliedRevision);

    expect(result).toEqual({
      ready: false,
      expectedRevision: appliedRevision,
      appliedRevision: null,
    });
    expect(consoleError).toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain('ECONNREFUSED');
    expect(JSON.stringify(result)).not.toContain('127.0.0.1');
  });

  it('rejects when the applied revision cannot be read', async () => {
    await expect(readAppliedRevision(TEST_DATABASE_URL)).resolves.toBe(appliedRevision);
    await expect(readAppliedRevision(unreachableDatabaseUrl)).rejects.toThrow();
  });
});
