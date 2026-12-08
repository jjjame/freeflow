import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectedBuildRevision } from '../../src/lib/server/build-info';

const sentryCapture = vi.hoisted(() => ({
  captureException: vi.fn(),
}));

vi.mock('../../src/lib/server/sentry', () => ({
  createSentryClient: () => ({
    enabled: true,
    captureException: sentryCapture.captureException,
    beginCheckIn: () => 'readiness-check-in',
    finishCheckIn: () => {},
    flush: async () => {},
  }),
}));

import { GET } from '../../src/routes/health/ready/+server';

const unreachableDatabaseUrl = 'postgres://freeflow:readiness-secret-marker@127.0.0.1:1/freeflow';

type HealthReadyHandler = (event: {
  locals: { databaseUrl: string; databaseSsl: 'disable' };
}) => Response | Promise<Response>;

const handleReady = GET as unknown as HealthReadyHandler;

function callReady(databaseUrl: string): Promise<Response> {
  return Promise.resolve(handleReady({ locals: { databaseUrl, databaseSsl: 'disable' } }));
}

beforeEach(() => {
  sentryCapture.captureException.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('readiness Sentry reporting', () => {
  it('keeps the not-ready response and records one sanitised readiness error with revisions', async () => {
    const response = await callReady(unreachableDatabaseUrl);
    const body = await response.text();

    expect(response.status).toBe(503);
    expect(JSON.parse(body)).toEqual({
      status: 'not-ready',
      expectedRevision: expectedBuildRevision,
      appliedRevision: null,
    });
    expect(body).not.toContain(unreachableDatabaseUrl);
    expect(body).not.toContain('ECONNREFUSED');
    expect(body).not.toContain('127.0.0.1');

    expect(sentryCapture.captureException).toHaveBeenCalledTimes(1);
    const [error, context] = sentryCapture.captureException.mock.calls[0] ?? [];
    expect(error).toBeInstanceOf(Error);
    expect(context).toMatchObject({
      routeId: '/health/ready',
      method: 'GET',
      status: 503,
      expectedRevision: expectedBuildRevision,
      appliedRevision: null,
    });
    const serialised = JSON.stringify({
      error: {
        name: error instanceof Error ? error.name : String(error),
        message: error instanceof Error ? error.message : String(error),
      },
      context,
    });
    expect(serialised).not.toContain(unreachableDatabaseUrl);
    expect(serialised).not.toContain('ECONNREFUSED');
    expect(serialised).not.toContain('readiness-secret-marker');
    expect(serialised).not.toContain('postgres://');
  });
});
