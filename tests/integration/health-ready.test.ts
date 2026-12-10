import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../../src/routes/health/ready/+server';
import { TEST_DATABASE_URL } from '../fixtures/database';

const expectedRevision = journalRevision();
const unreachableDatabaseUrl = 'postgres://freeflow:freeflow@127.0.0.1:1/freeflow';

type HealthReadyHandler = (event: {
  locals: { databaseUrl: string; databaseSsl: 'disable' };
}) => Response | Promise<Response>;

type Journal = {
  entries?: Array<{ when?: unknown }>;
};

type LogRecord = {
  event?: unknown;
  role?: unknown;
  error?: {
    name?: unknown;
    message?: unknown;
  };
};

const handleReady = GET as unknown as HealthReadyHandler;

function callReady(databaseUrl: string): Promise<Response> {
  return Promise.resolve(handleReady({ locals: { databaseUrl, databaseSsl: 'disable' } }));
}

function journalRevision(): number {
  const journal = JSON.parse(
    readFileSync(new URL('../../drizzle/meta/_journal.json', import.meta.url), 'utf8'),
  ) as Journal;
  const revisions = (journal.entries ?? [])
    .map((entry) => entry.when)
    .filter((when): when is number => typeof when === 'number');
  return Math.max(...revisions);
}

function captureConsoleOutput(): () => string {
  const spies = [
    vi.spyOn(console, 'log').mockImplementation(() => {}),
    vi.spyOn(console, 'warn').mockImplementation(() => {}),
    vi.spyOn(console, 'error').mockImplementation(() => {}),
  ];
  return () =>
    spies
      .flatMap((spy) => spy.mock.calls)
      .map((args) => args.map(String).join(' '))
      .join('\n');
}

function parseLogRecords(output: string): LogRecord[] {
  return output
    .split('\n')
    .filter((line) => line.trim() !== '')
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as LogRecord];
      } catch {
        return [];
      }
    });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('health readiness route', () => {
  it('reports ready with the expected and applied revision for a migrated database', async () => {
    const response = await callReady(TEST_DATABASE_URL);
    const body = (await response.json()) as {
      status?: string;
      expectedRevision?: number;
      appliedRevision?: number;
    };

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      status: 'ready',
      expectedRevision,
      appliedRevision: expectedRevision,
    });
  });

  it('reports not ready without exposing connection details for an unreachable database', async () => {
    const readConsole = captureConsoleOutput();
    const response = await callReady(unreachableDatabaseUrl);
    const body = await response.text();
    const logs = readConsole();

    expect(response.status).toBe(503);
    expect(JSON.parse(body)).toEqual({
      status: 'not-ready',
      expectedRevision,
      appliedRevision: null,
    });
    expect(body).not.toContain(unreachableDatabaseUrl);
    expect(body).not.toContain('ECONNREFUSED');
    expect(body).not.toContain('127.0.0.1');

    const failureRecord = parseLogRecords(logs).find(
      (record) => record.event === 'migration.readiness.failed',
    );
    expect(failureRecord).toBeDefined();
    expect(failureRecord?.role).toBe('web');
    expect(failureRecord?.error?.name).toEqual(expect.any(String));
    expect(failureRecord?.error?.name).not.toBe('');
    expect(failureRecord?.error?.message).toEqual(expect.any(String));
    expect(failureRecord?.error?.message).not.toBe('');
    expect(failureRecord?.error?.message).toMatch(/ECONNREFUSED|connect|timeout/i);
    expect(logs).not.toContain(unreachableDatabaseUrl);
    expect(logs).not.toContain('postgres://');
  });

  it('uses the committed journal revision as its expected build revision', async () => {
    const response = await callReady(TEST_DATABASE_URL);
    const body = (await response.json()) as { expectedRevision?: number };

    expect(body.expectedRevision).toBe(journalRevision());
  });
});
