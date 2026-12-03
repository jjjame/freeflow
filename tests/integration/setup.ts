import { beforeAll } from 'vitest';
import { runMigrations } from '../../src/lib/server/db/migrate';
import { seedCatalog } from '../../src/lib/server/db/seed';
import { TEST_DATABASE_URL } from '../fixtures/database';

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await seedCatalog(TEST_DATABASE_URL);
});
