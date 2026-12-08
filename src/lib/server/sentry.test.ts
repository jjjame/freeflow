import { describe, expect, it, vi } from 'vitest';
import { createLogger } from './logger';
import {
  createSentryClient,
  type SentryClientOptions,
  type SentryErrorContext,
} from './sentry';

const dsn = 'https://public-key-marker@telemetry.invalid/42';
const environment = 'test';
const release = 'commit-6ff970c';
const fixedNow = Date.parse('2026-12-08T10:00:00.000Z');

type EventPayload = {
  event_id?: unknown;
  timestamp?: unknown;
  release?: unknown;
  environment?: unknown;
  transaction?: unknown;
  tags?: Record<string, unknown>;
  exception?: {
    values?: Array<{
      type?: unknown;
      value?: unknown;
      stacktrace?: { frames?: Array<Record<string, unknown>> };
    }>;
  };
  request?: unknown;
  user?: unknown;
  breadcrumbs?: unknown;
};

type EnvelopeRequest = {
  url: string;
  init?: RequestInit;
  body: string;
};

function parseEnvelope(body: string): {
  header: Record<string, unknown>;
  itemHeader: Record<string, unknown>;
  payload: Record<string, unknown>;
} {
  const lines = body
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  const [header, itemHeader, payload] = lines;
  if (!header || !itemHeader || !payload) {
    throw new Error('The Sentry envelope needs a header, item header and payload');
  }
  return { header, itemHeader, payload };
}

function createRecordingFetch(response: Response = new Response('', { status: 200 })): {
  calls: EnvelopeRequest[];
  fetch: typeof fetch;
} {
  const calls: EnvelopeRequest[] = [];
  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    calls.push({ url, init, body: typeof init?.body === 'string' ? init.body : '' });
    return response;
  });
  return { calls, fetch: fetchImpl as unknown as typeof fetch };
}

function createOptions(overrides: Partial<SentryClientOptions> = {}): SentryClientOptions {
  return {
    dsn,
    environment,
    release,
    timeoutMs: 100,
    now: () => fixedNow,
    generateId: () => 'event-id-1',
    ...overrides,
  };
}

describe('Sentry exception transport', () => {
  it.each([undefined, '', '   '])(
    'stays disabled without a usable DSN and never calls fetch',
    async (dsnValue) => {
      const recording = createRecordingFetch();
      const client = createSentryClient(createOptions({ dsn: dsnValue, fetch: recording.fetch }));

      expect(client.enabled).toBe(false);
      client.captureException(new Error('catalog failed'), { routeId: '/routines' });
      const checkInId = client.beginCheckIn('freeflow-sync');
      client.finishCheckIn(checkInId, 'freeflow-sync', 'ok', 10);
      await client.flush();

      expect(recording.calls).toEqual([]);
    },
  );

  it('posts one envelope with exception details, deployment identity and request tags', async () => {
    const recording = createRecordingFetch();
    const client = createSentryClient(createOptions({ fetch: recording.fetch }));
    const error = new Error('Catalog unavailable');
    error.stack = [
      'Error: Catalog unavailable',
      '    at loadCatalog (/app/src/lib/server/catalog.ts:10:5)',
      '    at handle (/app/src/hooks.server.ts:42:9)',
    ].join('\n');

    client.captureException(error, {
      routeId: '/(app)/routines/[id]',
      method: 'GET',
      status: 503,
      requestId: 'request-123',
      path: '/routines/example',
    });
    await client.flush();

    expect(recording.calls).toHaveLength(1);
    const [request] = recording.calls;
    expect(request?.url).toBe('https://telemetry.invalid/api/42/envelope/');
    expect(request?.init?.method).toBe('POST');
    const { header, itemHeader, payload } = parseEnvelope(request?.body ?? '');
    const event = payload as EventPayload;

    expect(header.dsn).toBe(dsn);
    expect(itemHeader.type).toBe('event');
    expect(event.event_id).toBe('event-id-1');
    expect(event.timestamp).toBe('2026-12-08T10:00:00.000Z');
    expect(event.release).toBe(release);
    expect(event.environment).toBe(environment);
    expect(event.tags).toMatchObject({
      route_id: '/(app)/routines/[id]',
      http_method: 'GET',
      http_status: '503',
      request_id: 'request-123',
    });
    const exception = event.exception?.values?.[0];
    expect(exception?.type).toBe('Error');
    expect(exception?.value).toBe('Catalog unavailable');
    const frames = exception?.stacktrace?.frames ?? [];
    expect(frames).toHaveLength(2);
    expect(frames[0]).toMatchObject({
      filename: '/app/src/hooks.server.ts',
      lineno: 42,
      colno: 9,
      function: 'handle',
    });
    expect(frames[1]).toMatchObject({
      filename: '/app/src/lib/server/catalog.ts',
      lineno: 10,
      colno: 5,
      function: 'loadCatalog',
    });
    expect(event.request).toBeUndefined();
    expect(event.user).toBeUndefined();
    expect(
      event.breadcrumbs === undefined ||
        (Array.isArray(event.breadcrumbs) && event.breadcrumbs.length === 0),
    ).toBe(true);
  });

  it('drops forbidden context fields and reduces a request path to its pathname', async () => {
    const recording = createRecordingFetch();
    const client = createSentryClient(createOptions({ fetch: recording.fetch }));
    const context = {
      routeId: '/(app)/search',
      method: 'GET',
      status: 500,
      requestId: 'request-456',
      path: '/routines?q=search-marker&token=token-marker',
      password: 'password-marker',
      authorization: 'authorization-marker',
      cookie: 'cookie-marker',
      email: 'email-marker',
      preferences: { theme: 'preferences-marker' },
      favourites: ['favourites-marker'],
      dailySelection: { routineId: 'daily-selection-marker' },
      recommendationHistory: ['recommendation-history-marker'],
      search: 'search-marker',
      body: 'body-marker',
      headers: { authorization: 'headers-marker' },
      dsn: 'dsn-marker',
      apiKey: 'api-key-marker',
      token: 'token-field-marker',
    } as unknown as SentryErrorContext;

    client.captureException(new Error('Unhandled failure'), context);
    await client.flush();

    const [request] = recording.calls;
    expect(request).toBeDefined();
    const { payload } = parseEnvelope(request?.body ?? '');
    const serialised = JSON.stringify(payload);

    for (const marker of [
      'password-marker',
      'authorization-marker',
      'cookie-marker',
      'email-marker',
      'preferences-marker',
      'favourites-marker',
      'daily-selection-marker',
      'recommendation-history-marker',
      'search-marker',
      'token-marker',
      'body-marker',
      'headers-marker',
      'dsn-marker',
      'api-key-marker',
      'token-field-marker',
      'public-key-marker',
    ]) {
      expect(serialised).not.toContain(marker);
    }
    expect(serialised).toContain('"/routines"');
    expect(serialised).not.toContain('?q=');
  });

  it('redacts database URLs, DSNs and bearer tokens from captured error text and logs', async () => {
    const recording = createRecordingFetch();
    const records: Record<string, unknown>[] = [];
    const logger = createLogger({
      role: 'web',
      identifier: 'request-789',
      sink: (record) => {
        records.push(record);
      },
    });
    const client = createSentryClient(createOptions({ fetch: recording.fetch, logger }));
    const error = new Error(
      'connect postgres://freeflow:pg-marker@db.internal:5432/freeflow with Bearer bearer-marker and https://public-key-marker@telemetry.invalid/42',
    );

    client.captureException(error, {
      routeId: '/(app)/routines/[id]',
      method: 'GET',
      status: 500,
      requestId: 'request-789',
    });
    await client.flush();

    const [request] = recording.calls;
    const event = parseEnvelope(request?.body ?? '').payload as EventPayload;
    const serialisedEvent = JSON.stringify(event);
    const serialisedLogs = JSON.stringify(records);
    expect(event.exception?.values?.[0]?.value).not.toContain('pg-marker');
    expect(event.exception?.values?.[0]?.value).not.toContain('bearer-marker');
    expect(event.exception?.values?.[0]?.value).not.toContain('public-key-marker');
    expect(serialisedEvent).not.toContain('postgres://');
    expect(serialisedEvent).not.toContain('public-key-marker');
    expect(serialisedLogs).not.toContain('public-key-marker');
    expect(serialisedLogs).not.toContain('pg-marker');
  });

  it('returns immediately and settles flush within the timeout when fetch never resolves', async () => {
    const fetchMock = vi.fn(() => new Promise<Response>(() => {}));
    const client = createSentryClient(
      createOptions({ fetch: fetchMock as unknown as typeof fetch, timeoutMs: 25 }),
    );

    const captureStarted = performance.now();
    client.captureException(new Error('slow transport'), { routeId: '/routines' });
    const captureElapsed = performance.now() - captureStarted;
    expect(captureElapsed).toBeLessThan(50);

    const flushStarted = performance.now();
    const outcome = await Promise.race([
      client.flush().then(() => 'settled'),
      new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 500)),
    ]);
    const flushElapsed = performance.now() - flushStarted;

    expect(outcome).toBe('settled');
    expect(flushElapsed).toBeLessThan(500);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('swallows a rejecting transport after exactly one attempt', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('transport down');
    });
    const client = createSentryClient(
      createOptions({ fetch: fetchMock as unknown as typeof fetch, timeoutMs: 25 }),
    );
    const unhandled: unknown[] = [];
    const listener = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', listener);

    try {
      client.captureException(new Error('failed request'), { routeId: '/routines' });
      await client.flush();
      await new Promise<void>((resolve) => setImmediate(resolve));
    } finally {
      process.off('unhandledRejection', listener);
    }

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(unhandled).toEqual([]);
  });
});

describe('Sentry cron check-ins', () => {
  it.each(['ok', 'error'] as const)(
    'reports an in-progress and %s check-in with the same identifier',
    async (status) => {
      const recording = createRecordingFetch();
      const client = createSentryClient(
        createOptions({ fetch: recording.fetch, generateId: () => 'check-in-1' }),
      );

      const checkInId = client.beginCheckIn('freeflow-sync');
      client.finishCheckIn(checkInId, 'freeflow-sync', status, 750);
      await client.flush();

      expect(checkInId).toBe('check-in-1');
      expect(recording.calls).toHaveLength(2);
      const started = parseEnvelope(recording.calls[0]?.body ?? '');
      const finished = parseEnvelope(recording.calls[1]?.body ?? '');
      expect(started.itemHeader.type).toBe('check_in');
      expect(started.payload).toMatchObject({
        check_in_id: 'check-in-1',
        monitor_slug: 'freeflow-sync',
        status: 'in_progress',
        environment,
        release,
      });
      expect(finished.itemHeader.type).toBe('check_in');
      expect(finished.payload).toMatchObject({
        check_in_id: 'check-in-1',
        monitor_slug: 'freeflow-sync',
        status,
        duration: 0.75,
        environment,
        release,
      });
      expect(Number.isFinite(finished.payload.duration as number)).toBe(true);
      expect(recording.calls[0]?.url).toBe('https://telemetry.invalid/api/42/envelope/');
      expect(recording.calls[1]?.url).toBe('https://telemetry.invalid/api/42/envelope/');
    },
  );
});
