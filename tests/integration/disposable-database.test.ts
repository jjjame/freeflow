import { describe, expect, it } from 'vitest';
import { assertDisposableDatabaseUrl } from '../fixtures/disposable-database';

const remoteProductionUrl = 'postgres://user:pass@db.example.com:5432/production';
const loopbackTestUrl = 'postgres://freeflow:freeflow@127.0.0.1:5432/freeflow_test';
const localhostCiUrl = 'postgres://freeflow:freeflow@localhost:5432/freeflow';
const namedTestUrl = 'postgres://freeflow:freeflow@db.example.com:5432/freeflow_test';

describe('disposable database guard', () => {
  it('refuses a remote shared production database', () => {
    expect(() => assertDisposableDatabaseUrl(remoteProductionUrl)).toThrow();
  });

  it('accepts a loopback database whose name ends with _test', () => {
    expect(() => assertDisposableDatabaseUrl(loopbackTestUrl)).not.toThrow();
  });

  it('accepts a localhost CI database without a _test suffix', () => {
    expect(() => assertDisposableDatabaseUrl(localhostCiUrl)).not.toThrow();
  });

  it('accepts a non-loopback database whose name ends with _test', () => {
    expect(() => assertDisposableDatabaseUrl(namedTestUrl)).not.toThrow();
  });

  it('accepts an IPv6 loopback database', () => {
    expect(() =>
      assertDisposableDatabaseUrl('postgres://freeflow:freeflow@[::1]:5432/freeflow'),
    ).not.toThrow();
  });
});
