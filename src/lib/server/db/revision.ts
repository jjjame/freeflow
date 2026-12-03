import type { DatabaseSslMode } from '../config';
import { createLogger } from '../logger';
import { queryBounded, type PoolRole } from './pool';

const logger = createLogger({ role: 'jobs', identifier: 'migration-revision' });

export async function readAppliedRevision(
  databaseUrl: string,
  databaseSsl: DatabaseSslMode = 'disable',
  role: PoolRole = 'jobs',
): Promise<number> {
  const result = await queryBounded<{ applied: string | null }>(
    { role, databaseUrl, databaseSsl },
    'SELECT max(created_at) AS applied FROM drizzle.__drizzle_migrations',
  );
  const applied = result.rows[0]?.applied;
  if (applied === null || applied === undefined) {
    throw new Error('No applied migrations were found');
  }
  return Number(applied);
}

export async function checkMigrationReadiness(
  databaseUrl: string,
  expectedRevision: number,
  databaseSsl: DatabaseSslMode = 'disable',
  role: PoolRole = 'jobs',
): Promise<{ ready: boolean; expectedRevision: number; appliedRevision: number | null }> {
  try {
    const appliedRevision = await readAppliedRevision(databaseUrl, databaseSsl, role);
    return {
      ready: appliedRevision >= expectedRevision,
      expectedRevision,
      appliedRevision,
    };
  } catch {
    logger.error('migration.readiness.failed', new Error('Database readiness check failed'));
    return { ready: false, expectedRevision, appliedRevision: null };
  }
}
