import pg from 'pg';

const { Pool } = pg;

export async function readAppliedRevision(databaseUrl: string): Promise<number> {
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    const result = await pool.query<{ applied: string | null }>(
      'SELECT max(created_at) AS applied FROM drizzle.__drizzle_migrations',
    );
    const applied = result.rows[0]?.applied;
    if (applied === null || applied === undefined) {
      throw new Error('No applied migrations were found');
    }
    return Number(applied);
  } finally {
    await pool.end();
  }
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
