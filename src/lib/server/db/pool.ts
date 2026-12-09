import pg from 'pg';
import { createLogger } from '../logger';

const { Pool } = pg;

export type PoolRole = 'web' | 'migrate' | 'seed' | 'jobs';

export interface PoolConfig {
  role: PoolRole;
  databaseUrl: string;
  databaseSsl: 'require' | 'disable';
}

export interface BoundedPoolOptions {
  connectionString: string;
  max: number;
  connectionTimeoutMillis: number;
  idleTimeoutMillis: number;
  application_name: string;
  allowExitOnIdle: boolean;
  ssl?: { rejectUnauthorized: true };
}

export interface BoundedQueryResult<T> {
  rows: T[];
}

const applicationNames: Record<PoolRole, string> = {
  web: 'freeflow-web',
  migrate: 'freeflow-migrate',
  seed: 'freeflow-seed',
  jobs: 'freeflow-jobs',
};

const pools = new Map<string, pg.Pool>();

export function buildPoolOptions(config: PoolConfig): BoundedPoolOptions {
  const options: BoundedPoolOptions = {
    connectionString: config.databaseUrl,
    max: 10,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    application_name: applicationNames[config.role],
    allowExitOnIdle: config.role !== 'web',
  };
  if (config.databaseSsl === 'require') {
    options.ssl = { rejectUnauthorized: true };
  }
  return options;
}

export function getSharedPool(config: PoolConfig): pg.Pool {
  const key = `${config.role}:${config.databaseSsl}:${config.databaseUrl}`;
  const existing = pools.get(key);
  if (existing) {
    return existing;
  }
  const pool = new Pool(buildPoolOptions(config));
  const logger = createLogger({
    role: config.role,
    identifier: applicationNames[config.role],
  });
  pool.on('error', (error) => {
    logger.error('database.pool.failed', error);
  });
  pools.set(key, pool);
  return pool;
}

export async function closeSharedPools(): Promise<void> {
  const current = [...pools.values()];
  pools.clear();
  await Promise.all(current.map((pool) => pool.end()));
}

export async function queryBounded<T>(
  config: PoolConfig,
  text: string,
  params: readonly unknown[] = [],
): Promise<BoundedQueryResult<T>> {
  const result = await getSharedPool(config).query(text, [...params]);
  return { rows: result.rows as T[] };
}
