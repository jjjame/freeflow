import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  decodeChannelLookupFixtures,
  resolveChannelLookup,
  type ChannelLookupOptions,
} from './channel-lookup';
import type { Logger } from './logger';

const baseUrl = 'https://lookup.test/youtube/v3';
const apiKey = 'secret-api-key-marker';
const handle = 'secret-handle-marker';
const username = 'secret-username-marker';
const channelId = 'UCaaaaaaaaaaaaaaaaaaaaaa';
const otherChannelId = 'UCbbbbbbbbbbbbbbbbbbbbbb';

function item(id: string, title: string, customUrl?: string): Record<string, unknown> {
  return {
    id,
    snippet: customUrl === undefined ? { title } : { title, customUrl },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function itemsResponse(items: unknown[]): Response {
  return jsonResponse({ items });
}

function capturingFetch(responses: Response[]): {
  requested: string[];
  fetch: typeof fetch;
} {
  const requested: string[] = [];
  let index = 0;
  const fetchImpl = (async (input: RequestInfo | URL) => {
    requested.push(String(input));
    const response = responses[Math.min(index, responses.length - 1)];
    index += 1;
    if (response === undefined) {
      throw new Error('Missing fetch response');
    }
    return response;
  }) as typeof fetch;
  return { requested, fetch: fetchImpl };
}

function customFetch(
  responses: { handle?: Response; username?: Response },
  requested: string[] = [],
): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    requested.push(String(input));
    if (url.searchParams.has('forHandle')) {
      return responses.handle ?? itemsResponse([]);
    }
    if (url.searchParams.has('forUsername')) {
      return responses.username ?? itemsResponse([]);
    }
    throw new Error('Unexpected probe');
  }) as typeof fetch;
}

function lookupOptions(overrides: Partial<ChannelLookupOptions> = {}): ChannelLookupOptions {
  return {
    apiKey,
    baseUrl,
    env: { NODE_ENV: 'test' },
    ...overrides,
  };
}

interface CapturedLog {
  level: string;
  event: string;
  fields: Record<string, unknown> | undefined;
}

function capturingLogger(): { logs: CapturedLog[]; logger: Logger } {
  const logs: CapturedLog[] = [];
  const logger: Logger = {
    info(event, fields) {
      logs.push({ level: 'info', event, fields });
    },
    warn(event, fields) {
      logs.push({ level: 'warn', event, fields });
    },
    error(event, error, fields) {
      logs.push({ level: 'error', event, fields: { ...fields, error: String(error) } });
    },
  };
  return { logs, logger };
}

const originalWorkingDirectory = process.cwd();
let isolatedWorkingDirectory = '';

beforeAll(() => {
  isolatedWorkingDirectory = mkdtempSync(join(tmpdir(), 'freeflow-channel-lookup-cwd-'));
  process.chdir(isolatedWorkingDirectory);
});

afterAll(() => {
  process.chdir(originalWorkingDirectory);
  rmSync(isolatedWorkingDirectory, { recursive: true, force: true });
});

describe('channel lookup requests', () => {
  it('resolves a handle through the configured official API base URL and forHandle probe', async () => {
    const response = itemsResponse([item(channelId, 'Resolved Channel', '@ResolvedHandle')]);
    const { requested, fetch } = capturingFetch([response]);

    const result = await resolveChannelLookup(
      { target: 'handle', handle },
      lookupOptions({ fetch }),
    );

    expect(result).toEqual({
      status: 'resolved',
      source: 'handle',
      candidates: [{ channelId, displayName: 'Resolved Channel', handle: 'resolvedhandle' }],
    });
    expect(requested).toHaveLength(1);
    const request = new URL(requested[0]);
    expect(request.origin).toBe('https://lookup.test');
    expect(request.pathname).toBe('/youtube/v3/channels');
    expect(request.searchParams.get('part')).toBe('snippet');
    expect(request.searchParams.get('forHandle')).toBe(handle);
    expect(request.searchParams.get('key')).toBe(apiKey);
    expect(request.searchParams.has('forUsername')).toBe(false);
  });

  it('resolves a username through the forUsername probe', async () => {
    const response = itemsResponse([
      item(channelId, 'Username Channel', 'https://youtube.com/@UsernameHandle'),
    ]);
    const { requested, fetch } = capturingFetch([response]);

    const result = await resolveChannelLookup(
      { target: 'username', username },
      lookupOptions({ fetch }),
    );

    expect(result).toEqual({
      status: 'resolved',
      source: 'username',
      candidates: [{ channelId, displayName: 'Username Channel', handle: 'usernamehandle' }],
    });
    expect(requested).toHaveLength(1);
    const request = new URL(requested[0]);
    expect(request.searchParams.get('forUsername')).toBe(username);
    expect(request.searchParams.has('forHandle')).toBe(false);
  });

  it('tries forHandle then forUsername for a custom target and merges candidates by canonical id', async () => {
    const requested: string[] = [];
    const fetch = customFetch(
      {
        handle: itemsResponse([item(channelId, 'First Probe', '@FirstHandle')]),
        username: itemsResponse([
          item(channelId, 'First Probe', '@FirstHandle'),
          item(otherChannelId, 'Second Probe', '@SecondHandle'),
        ]),
      },
      requested,
    );

    const result = await resolveChannelLookup(
      { target: 'custom', name: username },
      lookupOptions({ fetch }),
    );

    expect(result).toEqual({
      status: 'resolved',
      source: 'custom',
      candidates: [
        { channelId, displayName: 'First Probe', handle: 'firsthandle' },
        { channelId: otherChannelId, displayName: 'Second Probe', handle: 'secondhandle' },
      ],
    });
    expect(requested).toHaveLength(2);
    const first = new URL(requested[0]);
    const second = new URL(requested[1]);
    expect(first.searchParams.get('forHandle')).toBe(username);
    expect(second.searchParams.get('forUsername')).toBe(username);
  });

  it('uses the submitted handle as context when the candidate has no custom URL', async () => {
    const { fetch } = capturingFetch([itemsResponse([item(channelId, 'No Custom URL')])]);

    const result = await resolveChannelLookup(
      { target: 'handle', handle },
      lookupOptions({ fetch }),
    );

    expect(result).toEqual({
      status: 'resolved',
      source: 'handle',
      candidates: [{ channelId, displayName: 'No Custom URL', handle }],
    });
  });

  it('returns every distinct candidate for more than one match', async () => {
    const { fetch } = capturingFetch([
      itemsResponse([
        item(channelId, 'First Candidate', '@First'),
        item(otherChannelId, 'Second Candidate', '@Second'),
      ]),
    ]);

    const result = await resolveChannelLookup(
      { target: 'handle', handle },
      lookupOptions({ fetch }),
    );

    expect(result).toEqual({
      status: 'resolved',
      source: 'handle',
      candidates: [
        { channelId, displayName: 'First Candidate', handle: 'first' },
        { channelId: otherChannelId, displayName: 'Second Candidate', handle: 'second' },
      ],
    });
  });

  it('returns no_match for a valid response with no items', async () => {
    const { fetch } = capturingFetch([itemsResponse([])]);

    const result = await resolveChannelLookup(
      { target: 'handle', handle },
      lookupOptions({ fetch }),
    );

    expect(result).toEqual({ status: 'no_match', source: 'handle' });
  });
});

describe('channel lookup unavailable outcomes', () => {
  it.each([
    ['missing', undefined],
    ['blank', '   '],
  ])('returns missing_key with no fetch when the key is %s', async (_label, key) => {
    const { requested, fetch } = capturingFetch([itemsResponse([])]);

    const result = await resolveChannelLookup(
      { target: 'handle', handle },
      {
        apiKey: key,
        baseUrl,
        fetch,
        env: { NODE_ENV: 'test' },
      },
    );

    expect(result).toEqual({
      status: 'unavailable',
      source: 'handle',
      reason: 'missing_key',
    });
    expect(requested).toHaveLength(0);
  });

  it.each([401, 403, 429, 500])(
    'maps an HTTP %i response to request_failed without retrying',
    async (status) => {
      const { requested, fetch } = capturingFetch([jsonResponse({}, status)]);

      const result = await resolveChannelLookup(
        { target: 'handle', handle },
        lookupOptions({ fetch }),
      );

      expect(result).toEqual({
        status: 'unavailable',
        source: 'handle',
        reason: 'request_failed',
      });
      expect(requested).toHaveLength(1);
    },
  );

  it('maps a thrown network error to request_failed without throwing', async () => {
    const injectedFetch = (async () => {
      throw new Error('network down');
    }) as typeof fetch;

    const result = await resolveChannelLookup(
      { target: 'handle', handle },
      lookupOptions({ fetch: injectedFetch }),
    );

    expect(result).toEqual({
      status: 'unavailable',
      source: 'handle',
      reason: 'request_failed',
    });
  });

  it('maps malformed JSON to invalid_response', async () => {
    const injectedFetch = (async () =>
      new Response('not json', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as typeof fetch;

    const result = await resolveChannelLookup(
      { target: 'handle', handle },
      lookupOptions({ fetch: injectedFetch }),
    );

    expect(result).toEqual({
      status: 'unavailable',
      source: 'handle',
      reason: 'invalid_response',
    });
  });

  it.each([
    ['missing items', { notItems: [] }],
    ['non-array items', { items: 'invalid' }],
    ['missing candidate id', { items: [{ snippet: { title: 'Missing id' } }] }],
    ['missing candidate title', { items: [{ id: channelId, snippet: {} }] }],
  ])('maps %s to invalid_response', async (_label, body) => {
    const { fetch } = capturingFetch([jsonResponse(body)]);

    const result = await resolveChannelLookup(
      { target: 'handle', handle },
      lookupOptions({ fetch }),
    );

    expect(result).toEqual({
      status: 'unavailable',
      source: 'handle',
      reason: 'invalid_response',
    });
  });
});

describe('channel lookup logging', () => {
  it('logs only the failure reason and source kind without the submitted values or key', async () => {
    const injectedFetch = (async () => {
      throw new Error('network down');
    }) as typeof fetch;
    const logs: unknown[] = [];
    const isolatedLogger: Logger = {
      info(event, fields) {
        logs.push({ event, fields });
      },
      warn(event, fields) {
        logs.push({ event, fields });
      },
      error(event, error, fields) {
        logs.push({ event, fields, error: String(error) });
      },
    };

    const result = await resolveChannelLookup(
      { target: 'handle', handle },
      lookupOptions({ fetch: injectedFetch, logger: isolatedLogger }),
    );

    expect(result).toEqual({
      status: 'unavailable',
      source: 'handle',
      reason: 'request_failed',
    });
    const serialised = JSON.stringify(logs);
    expect(serialised).toContain('request_failed');
    expect(serialised).toContain('handle');
    expect(serialised).not.toContain(handle);
    expect(serialised).not.toContain(apiKey);
    expect(serialised).not.toContain('https://lookup.test');
  });

  it('logs nothing containing the submitted handle or key after a successful lookup', async () => {
    const { logs, logger } = capturingLogger();
    const { fetch } = capturingFetch([itemsResponse([item(channelId, 'Logged Safe')])]);

    await resolveChannelLookup({ target: 'handle', handle }, lookupOptions({ fetch, logger }));

    const serialised = JSON.stringify(logs);
    expect(serialised).not.toContain(handle);
    expect(serialised).not.toContain(apiKey);
  });
});

describe('channel lookup fixtures', () => {
  const fixtures = {
    'handle:e2e-resolved': {
      status: 'resolved' as const,
      candidates: [{ channelId, displayName: 'Fixture Resolved', handle: 'e2e-resolved' }],
    },
    'username:e2e-resolved': { status: 'no_match' as const },
  };

  it('decodes a fixture object from JSON', () => {
    expect(decodeChannelLookupFixtures(JSON.stringify(fixtures))).toEqual(fixtures);
  });

  it.each([
    ['undefined', undefined],
    ['blank', '   '],
    ['malformed JSON', '{not json'],
    ['a JSON array', '[]'],
    ['a JSON scalar', '"fixtures"'],
  ])('returns null for %s', (_label, raw) => {
    expect(decodeChannelLookupFixtures(raw)).toBeNull();
  });

  it('uses the environment fixtures without a key or fetch', async () => {
    const requested: string[] = [];
    const fixtureFetch = (async (input: RequestInfo | URL) => {
      requested.push(String(input));
      throw new Error('fetch must not run for fixtures');
    }) as typeof fetch;

    const result = await resolveChannelLookup(
      { target: 'handle', handle: 'e2e-resolved' },
      {
        baseUrl,
        fetch: fixtureFetch,
        env: {
          NODE_ENV: 'test',
          YOUTUBE_CHANNEL_LOOKUP_FIXTURES: JSON.stringify(fixtures),
        },
      },
    );

    expect(result).toEqual({
      status: 'resolved',
      source: 'handle',
      candidates: [{ channelId, displayName: 'Fixture Resolved', handle: 'e2e-resolved' }],
    });
    expect(requested).toHaveLength(0);
  });

  it('uses the fallback fixture file outside production without a key or fetch', async () => {
    const previousWorkingDirectory = process.cwd();
    const temporaryDirectory = mkdtempSync(join(tmpdir(), 'freeflow-channel-lookup-'));
    try {
      mkdirSync(join(temporaryDirectory, '.git', 'tech-lead'), { recursive: true });
      writeFileSync(
        join(temporaryDirectory, '.git', 'tech-lead', 'channel-lookup-fixtures.json'),
        JSON.stringify(fixtures),
      );
      process.chdir(temporaryDirectory);
      const requested: string[] = [];
      const injectedFetch = (async (input: RequestInfo | URL) => {
        requested.push(String(input));
        throw new Error('fetch must not run for fixtures');
      }) as typeof fetch;

      const result = await resolveChannelLookup(
        { target: 'handle', handle: 'e2e-resolved' },
        { baseUrl, fetch: injectedFetch, env: { NODE_ENV: 'test' } },
      );

      expect(result).toEqual({
        status: 'resolved',
        source: 'handle',
        candidates: [{ channelId, displayName: 'Fixture Resolved', handle: 'e2e-resolved' }],
      });
      expect(requested).toHaveLength(0);
    } finally {
      process.chdir(previousWorkingDirectory);
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  });

  it('prefers environment fixtures over the fallback file', async () => {
    const previousWorkingDirectory = process.cwd();
    const temporaryDirectory = mkdtempSync(join(tmpdir(), 'freeflow-channel-lookup-env-'));
    try {
      mkdirSync(join(temporaryDirectory, '.git', 'tech-lead'), { recursive: true });
      writeFileSync(
        join(temporaryDirectory, '.git', 'tech-lead', 'channel-lookup-fixtures.json'),
        JSON.stringify({ 'handle:e2e-resolved': { status: 'no_match' } }),
      );
      process.chdir(temporaryDirectory);

      const result = await resolveChannelLookup(
        { target: 'handle', handle: 'e2e-resolved' },
        {
          env: {
            NODE_ENV: 'test',
            YOUTUBE_CHANNEL_LOOKUP_FIXTURES: JSON.stringify(fixtures),
          },
        },
      );

      expect(result).toEqual({
        status: 'resolved',
        source: 'handle',
        candidates: [{ channelId, displayName: 'Fixture Resolved', handle: 'e2e-resolved' }],
      });
    } finally {
      process.chdir(previousWorkingDirectory);
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  });

  it('ignores fixture mappings in production', async () => {
    const { requested, fetch } = capturingFetch([
      itemsResponse([item(channelId, 'Live Production Response')]),
    ]);

    const result = await resolveChannelLookup(
      { target: 'handle', handle },
      {
        apiKey,
        baseUrl,
        fetch,
        env: {
          NODE_ENV: 'production',
          YOUTUBE_CHANNEL_LOOKUP_FIXTURES: JSON.stringify(fixtures),
        },
      },
    );

    expect(result).toEqual({
      status: 'resolved',
      source: 'handle',
      candidates: [{ channelId, displayName: 'Live Production Response', handle }],
    });
    expect(requested).toHaveLength(1);
  });

  it('returns missing_key when no fixtures exist and the key is absent', async () => {
    const { requested, fetch } = capturingFetch([itemsResponse([])]);

    const result = await resolveChannelLookup(
      { target: 'handle', handle },
      {
        baseUrl,
        fetch,
        env: { NODE_ENV: 'test' },
      },
    );

    expect(result).toEqual({
      status: 'unavailable',
      source: 'handle',
      reason: 'missing_key',
    });
    expect(requested).toHaveLength(0);
  });
});
