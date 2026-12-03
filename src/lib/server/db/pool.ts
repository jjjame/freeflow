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

export function buildPoolOptions(config: PoolConfig): BoundedPoolOptions {
  throw new Error('not implemented');
}

export function getSharedPool(config: PoolConfig): unknown {
  throw new Error('not implemented');
}

export async function queryBounded<T>(
  config: PoolConfig,
  text: string,
  params: readonly unknown[] = [],
): Promise<BoundedQueryResult<T>> {
  throw new Error('not implemented');
}
