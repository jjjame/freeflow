import pg from 'pg';

const { Pool } = pg;

const pools = new Map<string, pg.Pool>();

function poolFor(databaseUrl: string) {
  let pool = pools.get(databaseUrl);
  if (!pool) {
    pool = new Pool({
      connectionString: databaseUrl,
      max: 10,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
      allowExitOnIdle: true,
    });
    pool.on('error', () => {});
    pools.set(databaseUrl, pool);
  }
  return pool;
}

export async function readAppliedRevision(databaseUrl: string): Promise<number> {
  const result = await poolFor(databaseUrl).query<{ applied: string | null }>(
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
): Promise<{ ready: boolean; expectedRevision: number; appliedRevision: number | null }> {
  try {
    const appliedRevision = await readAppliedRevision(databaseUrl);
    return {
      ready: appliedRevision >= expectedRevision,
      expectedRevision,
      appliedRevision,
    };
  } catch (error) {
    const name = error instanceof Error ? error.name : 'UnknownError';
    const message = error instanceof Error ? error.message : String(error);
    console.error('Migration readiness check failed', { name, message });
    return { ready: false, expectedRevision, appliedRevision: null };
  }
}
