import { describe, expect, it } from 'vitest';
import { buildPoolOptions, getSharedPool, type PoolConfig, type PoolRole } from './pool';

const productionDatabaseUrl = 'postgres://freeflow:production-password@db.internal:5432/freeflow';

function poolConfig(role: PoolRole, databaseSsl: 'require' | 'disable' = 'disable'): PoolConfig {
  return {
    role,
    databaseUrl: productionDatabaseUrl,
    databaseSsl,
  };
}

describe('bounded pool options', () => {
  it.each([
    ['web', false],
    ['migrate', true],
    ['seed', true],
    ['jobs', true],
  ] as Array<[PoolRole, boolean]>)(
    'builds bounded options for the %s role',
    (role, allowExitOnIdle) => {
      const options = buildPoolOptions(poolConfig(role));

      expect(options).toMatchObject({
        connectionString: productionDatabaseUrl,
        max: 10,
        connectionTimeoutMillis: 5000,
        idleTimeoutMillis: 30000,
        allowExitOnIdle,
      });
      expect(typeof options.application_name).toBe('string');
      expect(options.application_name.length).toBeGreaterThan(0);
    },
  );

  it('uses a distinct application_name per role', () => {
    const applicationNames = (['web', 'migrate', 'seed', 'jobs'] as PoolRole[]).map(
      (role) => buildPoolOptions(poolConfig(role)).application_name,
    );

    expect(new Set(applicationNames).size).toBe(4);
  });

  it('enables TLS certificate verification when DATABASE_SSL is require', () => {
    const options = buildPoolOptions(poolConfig('web', 'require'));

    expect(options.ssl).toMatchObject({ rejectUnauthorized: true });
    expect(options.ssl?.rejectUnauthorized).not.toBe(false);
  });

  it('omits TLS when DATABASE_SSL is disable', () => {
    const options = buildPoolOptions(poolConfig('web', 'disable'));

    expect(options.ssl).toBeUndefined();
  });

  it('reuses one pool per role and database URL', () => {
    const web = poolConfig('web');

    expect(getSharedPool(web)).toBe(getSharedPool({ ...web }));
    expect(getSharedPool(web)).not.toBe(getSharedPool(poolConfig('jobs')));
    expect(getSharedPool(web)).not.toBe(
      getSharedPool({ ...web, databaseUrl: 'postgres://freeflow:freeflow@db.internal:5432/other' }),
    );
  });
});
