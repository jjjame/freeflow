import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { Socket } from 'node:net';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { registerChannel } from '../../src/lib/server/channels';
import { runSync } from '../../src/lib/server/import';
import { createLogger } from '../../src/lib/server/logger';
import {
  createSentryClient,
  type SentryClient,
  type SentryErrorContext,
} from '../../src/lib/server/sentry';
import { countSourceStatuses } from '../../src/lib/server/source-check';
import {
  YoutubeRequestError,
  type YoutubeClient,
  type YoutubeVideo,
} from '../../src/lib/server/youtube';
import { TEST_DATABASE_URL } from '../fixtures/database';
import { runForChannel, syncRuns } from '../fixtures/sync-runs';
import {
  asUploadsPage,
  asYoutubeVideos,
  recordedPlaylistItem,
  recordedVideo,
  type RecordedUpload,
} from '../fixtures/youtube';

const { Pool } = pg;

const pool = new Pool({ connectionString: TEST_DATABASE_URL });
const channelStates: Array<{ id: string; enabled: boolean }> = [];
const createdChannelIds = new Set<string>();
const createdRunIds = new Set<string>();

interface EnvelopeRequest {
  method: string;
  url: string;
  body: string;
}

interface CapturedError {
  error: unknown;
  context?: SentryErrorContext;
}

interface CapturedCheckIn {
  phase: 'begin' | 'finish';
  checkInId: string;
  monitorSlug: string;
  status?: 'ok' | 'error';
  durationMs?: number;
}

type EnvelopeEvent = {
  release?: unknown;
  environment?: unknown;
  event_id?: unknown;
  transaction?: unknown;
  exception?: { values?: Array<{ type?: unknown; value?: unknown }> };
};

async function query(text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  const result = await pool.query(text, values);
  return result.rows as Record<string, unknown>[];
}

function uniqueChannelId(): string {
  return `UC${randomUUID().replaceAll('-', '').slice(0, 22)}`;
}

function uniqueVideoId(): string {
  return `v${randomUUID().replaceAll('-', '').slice(0, 10)}`;
}

async function seededAdminId(): Promise<string> {
  const rows = await query('SELECT id FROM users WHERE email = $1', ['admin@freeflow.test']);
  const id = rows[0]?.id;
  if (!id) {
    throw new Error('The seeded admin account is required');
  }
  return String(id);
}

async function registerFixtureChannel() {
  const channel = await registerChannel(TEST_DATABASE_URL, {
    youtubeChannelId: uniqueChannelId(),
    displayName: `Observability Channel ${randomUUID()}`,
    enabled: true,
    actorUserId: await seededAdminId(),
    method: 'manual',
  });
  createdChannelIds.add(channel.id);
  return channel;
}

function uploadRecord(channelId: string, videoId: string): RecordedUpload {
  const title = 'Observability Routine';
  const description = 'A routine for telemetry integration';
  return {
    playlistItem: recordedPlaylistItem(channelId, videoId, title, description),
    video: recordedVideo(channelId, videoId, title, description, 'PT5M'),
  };
}

function createFakeClient(uploads: RecordedUpload[], failEveryAttempt: boolean): YoutubeClient {
  return {
    async resolveUploadsPlaylistId(channelId) {
      return `UU-${channelId}`;
    },
    async listUploads() {
      if (failEveryAttempt) {
        throw new YoutubeRequestError();
      }
      return asUploadsPage(uploads);
    },
    async getVideos(): Promise<YoutubeVideo[]> {
      return asYoutubeVideos(uploads);
    },
  };
}

function createSentryRecorder(): {
  recorder: SentryClient;
  errors: CapturedError[];
  checkIns: CapturedCheckIn[];
} {
  const errors: CapturedError[] = [];
  const checkIns: CapturedCheckIn[] = [];
  let sequence = 0;
  return {
    errors,
    checkIns,
    recorder: {
      enabled: true,
      captureException(error, context) {
        errors.push({ error, context });
      },
      beginCheckIn(monitorSlug) {
        sequence += 1;
        const checkInId = `check-in-${sequence}`;
        checkIns.push({ phase: 'begin', checkInId, monitorSlug });
        return checkInId;
      },
      finishCheckIn(checkInId, monitorSlug, status, durationMs) {
        checkIns.push({ phase: 'finish', checkInId, monitorSlug, status, durationMs });
      },
      async flush() {
        return;
      },
    },
  };
}

function syncOptions(
  client: YoutubeClient,
  recorder: SentryClient,
  logger?: ReturnType<typeof createLogger>,
) {
  return {
    databaseUrl: TEST_DATABASE_URL,
    client,
    logger,
    retryDelayMs: 0,
    sentry: recorder,
  } as Parameters<typeof runSync>[0] & { sentry: SentryClient };
}

async function syncWith(client: YoutubeClient, recorder: SentryClient) {
  const result = await runSync(syncOptions(client, recorder));
  for (const run of syncRuns(result)) {
    createdRunIds.add(run.runId);
  }
  return result;
}

function deferredSignal(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('The test server needs a TCP address');
  }
  return address.port;
}

async function closeServer(server: Server, sockets: Socket[] = []): Promise<void> {
  for (const socket of sockets) {
    socket.destroy();
  }
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

async function startRecordingEnvelopeServer(): Promise<{
  dsn: string;
  requests: EnvelopeRequest[];
  close: () => Promise<void>;
}> {
  const requests: EnvelopeRequest[] = [];
  const server = createServer((request, response) => {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', (chunk: string) => {
      body += chunk;
    });
    request.on('end', () => {
      requests.push({ method: request.method ?? '', url: request.url ?? '', body });
      response.statusCode = 200;
      response.end('{}');
    });
  });
  const port = await listen(server);
  return {
    dsn: `http://public-key-marker@127.0.0.1:${port}/7`,
    requests,
    close: () => closeServer(server),
  };
}

async function startSilentServer(): Promise<{
  dsn: string;
  close: () => Promise<void>;
}> {
  const sockets: Socket[] = [];
  const server = createServer(() => {});
  server.on('connection', (socket) => {
    sockets.push(socket);
  });
  const port = await listen(server);
  return {
    dsn: `http://public-key-marker@127.0.0.1:${port}/9`,
    close: () => closeServer(server, sockets),
  };
}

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

beforeAll(async () => {
  const rows = await query('SELECT id, enabled FROM channels');
  for (const row of rows) {
    channelStates.push({ id: String(row.id), enabled: Boolean(row.enabled) });
  }
  await query('UPDATE channels SET enabled = false');
});

afterEach(async () => {
  const channelIds = [...createdChannelIds];
  const runIds = [...createdRunIds];
  if (channelIds.length > 0) {
    await query(
      `DELETE FROM routine_tags
        WHERE routine_id IN (SELECT id FROM routines WHERE channel_id = ANY($1::uuid[]))`,
      [channelIds],
    );
    await query('DELETE FROM routines WHERE channel_id = ANY($1::uuid[])', [channelIds]);
    await query('DELETE FROM channel_default_tags WHERE channel_id = ANY($1::uuid[])', [
      channelIds,
    ]);
    await query('DELETE FROM channels WHERE id = ANY($1::uuid[])', [channelIds]);
  }
  if (runIds.length > 0) {
    await query('DELETE FROM import_issues WHERE run_id = ANY($1::uuid[])', [runIds]);
    await query('DELETE FROM import_runs WHERE id = ANY($1::uuid[])', [runIds]);
  }
  createdChannelIds.clear();
  createdRunIds.clear();
});

afterAll(async () => {
  for (const channel of channelStates) {
    await query('UPDATE channels SET enabled = $2 WHERE id = $1', [channel.id, channel.enabled]);
  }
  await pool.end();
});

describe('Sentry HTTP transport', () => {
  it('posts one envelope with release, environment and no query or context markers', async () => {
    const server = await startRecordingEnvelopeServer();
    try {
      const client = createSentryClient({
        dsn: server.dsn,
        environment: 'test',
        release: 'integration-release',
        timeoutMs: 1000,
        now: () => Date.parse('2026-12-08T10:00:00.000Z'),
        generateId: () => 'integration-event-id',
        fetch: globalThis.fetch,
      });
      client.captureException(new Error('integration failure'), {
        routeId: '/(app)/routines/[id]',
        method: 'GET',
        status: 500,
        requestId: 'integration-request',
        path: '/routines?q=search-marker&token=token-marker',
      });
      await client.flush();

      expect(server.requests).toHaveLength(1);
      const [request] = server.requests;
      expect(request?.method).toBe('POST');
      expect(request?.url).toBe('/api/7/envelope/');
      const { header, itemHeader, payload } = parseEnvelope(request?.body ?? '');
      const event = payload as EnvelopeEvent;
      expect(header.dsn).toBe(server.dsn);
      expect(itemHeader.type).toBe('event');
      expect(event.event_id).toBe('integration-event-id');
      expect(event.release).toBe('integration-release');
      expect(event.environment).toBe('test');
      expect(event.exception?.values?.[0]?.type).toBe('Error');
      expect(event.exception?.values?.[0]?.value).toBe('integration failure');
      const serialised = JSON.stringify(payload);
      expect(serialised).not.toContain('search-marker');
      expect(serialised).not.toContain('token-marker');
      expect(serialised).not.toContain('public-key-marker');
    } finally {
      await server.close();
    }
  });

  it('returns promptly and settles flush when the transport never responds', async () => {
    const server = await startSilentServer();
    try {
      const client = createSentryClient({
        dsn: server.dsn,
        environment: 'test',
        release: 'integration-release',
        timeoutMs: 40,
        now: () => Date.parse('2026-12-08T10:00:00.000Z'),
        generateId: () => 'integration-event-id',
        fetch: globalThis.fetch,
      });

      const captureStarted = performance.now();
      client.captureException(new Error('slow integration failure'), { routeId: '/routines' });
      const captureElapsed = performance.now() - captureStarted;
      expect(captureElapsed).toBeLessThan(100);

      const flushStarted = performance.now();
      const outcome = await Promise.race([
        client.flush().then(() => 'settled'),
        new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 1000)),
      ]);
      const flushElapsed = performance.now() - flushStarted;
      expect(outcome).toBe('settled');
      expect(flushElapsed).toBeLessThan(1000);
    } finally {
      await server.close();
    }
  });
});

describe('sync Sentry reporting', () => {
  it('records one channel failure and a failed sync check-in when every attempt fails', async () => {
    const channel = await registerFixtureChannel();
    const { recorder, errors, checkIns } = createSentryRecorder();

    const result = await syncWith(createFakeClient([], true), recorder);
    const run = runForChannel(result, channel.id);

    expect(result.status).toBe('failed');
    expect(run.status).toBe('failed');
    expect(errors).toHaveLength(1);
    expect(errors[0]?.error).toBeInstanceOf(YoutubeRequestError);
    expect(errors[0]?.context).toMatchObject({
      requestId: run.runId,
      channelId: channel.youtubeChannelId,
      reason: 'request_failed',
    });
    const finished = checkIns.filter((checkIn) => checkIn.phase === 'finish');
    expect(finished).toHaveLength(1);
    expect(finished[0]).toMatchObject({
      monitorSlug: 'freeflow-sync',
      status: 'error',
    });
    expect(finished[0]?.checkInId).toBe(checkIns[0]?.checkInId);
    expect(Number.isInteger(finished[0]?.durationMs as number)).toBe(true);
  });

  it('records an ok sync check-in for a successful run', async () => {
    await registerFixtureChannel();
    const { recorder, errors, checkIns } = createSentryRecorder();

    const result = await syncWith(createFakeClient([], false), recorder);

    expect(result.status).toBe('completed');
    expect(errors).toEqual([]);
    const finished = checkIns.filter((checkIn) => checkIn.phase === 'finish');
    expect(finished).toHaveLength(1);
    expect(finished[0]).toMatchObject({
      monitorSlug: 'freeflow-sync',
      status: 'ok',
    });
    expect(finished[0]?.checkInId).toBe(checkIns[0]?.checkInId);
    expect(Number.isInteger(finished[0]?.durationMs as number)).toBe(true);
  });

  it('does not record a failed check-in for a skipped overlapping run', async () => {
    const channel = await registerFixtureChannel();
    const upload = uploadRecord(channel.youtubeChannelId, uniqueVideoId());
    const base = createFakeClient([upload], false);
    const firstStarted = deferredSignal();
    const release = deferredSignal();
    let firstBlocked = false;
    const firstClient: YoutubeClient = {
      ...base,
      async listUploads(playlistId, pageToken) {
        if (!firstBlocked) {
          firstBlocked = true;
          firstStarted.resolve();
          await release.promise;
        }
        return base.listUploads(playlistId, pageToken);
      },
    };
    const first = createSentryRecorder();
    const second = createSentryRecorder();

    const firstRun = runSync(syncOptions(firstClient, first.recorder));
    await firstStarted.promise;
    const secondResult = await runSync(syncOptions(base, second.recorder));
    release.resolve();
    const firstResult = await firstRun;
    for (const run of syncRuns(firstResult)) {
      createdRunIds.add(run.runId);
    }
    for (const run of syncRuns(secondResult)) {
      createdRunIds.add(run.runId);
    }

    expect(secondResult.status).toBe('skipped');
    expect(syncRuns(secondResult)).toHaveLength(1);
    expect(syncRuns(secondResult)[0]).toMatchObject({ channelId: null, status: 'skipped' });
    expect(second.errors).toEqual([]);
    const secondFinished = second.checkIns.filter((checkIn) => checkIn.phase === 'finish');
    expect(secondFinished.some((checkIn) => checkIn.status === 'error')).toBe(false);
  });
});

describe('source availability telemetry', () => {
  it('logs only integer available and unavailable counts through the supplied logger', async () => {
    const records: Record<string, unknown>[] = [];
    const logger = createLogger({
      role: 'web',
      identifier: 'request-source-counts',
      sink: (record) => {
        records.push(record);
      },
    });
    const rows = await query(
      'SELECT source_status, count(*)::int AS count FROM routines GROUP BY source_status',
    );
    const expected = { available: 0, unavailable: 0 };
    for (const row of rows) {
      expected[row.source_status as 'available' | 'unavailable'] = Number(row.count);
    }

    const counts = await countSourceStatuses(TEST_DATABASE_URL, 'disable', logger);

    expect(counts).toEqual(expected);
    expect(records).toHaveLength(1);
    const [record] = records;
    expect(record).toMatchObject({
      event: 'source.status.counted',
      identifier: 'request-source-counts',
      available: expected.available,
      unavailable: expected.unavailable,
    });
    expect(Number.isInteger(record.available as number)).toBe(true);
    expect(Number.isInteger(record.unavailable as number)).toBe(true);
    expect(Object.keys(record ?? {}).sort()).toEqual([
      'available',
      'event',
      'identifier',
      'level',
      'role',
      'timestamp',
      'unavailable',
    ]);
  });
});
