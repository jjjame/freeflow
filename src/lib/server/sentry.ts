import { randomUUID } from 'node:crypto';
import type { Logger } from './logger';

export type SentryCheckInStatus = 'ok' | 'error';

export interface SentryErrorContext {
  routeId?: string;
  method?: string;
  status?: number;
  requestId?: string;
  path?: string;
  runId?: string;
  job?: string;
  channelId?: string;
  reason?: string;
  expectedRevision?: number;
  appliedRevision?: number | null;
}

export interface SentryClientOptions {
  dsn?: string;
  environment: string;
  release: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
  now?: () => number;
  generateId?: () => string;
  logger?: Logger;
}

export interface SentryClient {
  readonly enabled: boolean;
  captureException(error: unknown, context?: SentryErrorContext): void;
  beginCheckIn(monitorSlug: string): string;
  finishCheckIn(
    checkInId: string,
    monitorSlug: string,
    status: SentryCheckInStatus,
    durationMs: number,
  ): void;
  flush(): Promise<void>;
}

interface ParsedDsn {
  dsn: string;
  endpoint: string;
  publicKey: string;
}

interface StackFrame {
  filename: string;
  function?: string;
  lineno: number;
  colno: number;
  in_app: boolean;
}

const defaultTimeoutMs = 1000;
const envelopeContentType = 'application/x-sentry-envelope';

function parseDsn(value: string | undefined): ParsedDsn | null {
  const dsn = value?.trim();
  if (!dsn) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(dsn);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return null;
  }
  if (!url.username) {
    return null;
  }
  const segments = url.pathname.split('/').filter((segment) => segment.length > 0);
  const project = segments.pop();
  if (!project) {
    return null;
  }
  const prefix = segments.join('/');
  const endpoint = `${url.protocol}//${url.host}${prefix ? `/${prefix}` : ''}/api/${project}/envelope/`;
  return { dsn, endpoint, publicKey: url.username };
}

function sanitiseText(value: string): string {
  return value
    .replace(/postgres(?:ql)?:\/\/\S+/gi, '[redacted]')
    .replace(/\bBearer\s+[^\s]+/gi, 'Bearer [redacted]')
    .replace(
      /\b(password|secret|token|api_key|apikey|authorization|cookie|q|search)=([^\s&;,'"}\]]*)/gi,
      '$1=[redacted]',
    )
    .replace(/[a-z][a-z0-9+.-]*:\/\/[^\s/@]+(?::[^\s/@]*)?@[^\s]+/gi, '[redacted]')
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[redacted-email]');
}

function errorIdentity(error: unknown): { type: string; value: string } {
  let name = 'Error';
  let message = 'Unavailable error';
  try {
    if (error instanceof Error) {
      if (typeof error.name === 'string') {
        name = error.name;
      }
      message = typeof error.message === 'string' ? error.message : String(error);
    } else if (typeof error === 'string') {
      message = error;
    } else {
      message = String(error);
    }
  } catch {
    return { type: 'Error', value: 'Unavailable error' };
  }
  return { type: sanitiseText(name), value: sanitiseText(message) };
}

function errorStack(error: unknown): string | undefined {
  try {
    if (typeof error === 'object' && error !== null && 'stack' in error) {
      const stack = (error as { stack?: unknown }).stack;
      return typeof stack === 'string' ? stack : undefined;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function parseFrame(line: string): StackFrame | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('at ')) {
    return null;
  }
  const match = /^at\s+(?:(.*?)\s+\()?(.+?):(\d+):(\d+)\)?$/.exec(trimmed);
  if (!match) {
    return null;
  }
  const filename = match[2];
  const lineno = Number.parseInt(match[3] ?? '', 10);
  const colno = Number.parseInt(match[4] ?? '', 10);
  if (!filename || !Number.isFinite(lineno) || !Number.isFinite(colno)) {
    return null;
  }
  const rawFunction = match[1]?.replace(/^(?:async\s+|new\s+)/, '');
  return {
    filename,
    function: rawFunction || undefined,
    lineno,
    colno,
    in_app: !filename.includes('node_modules'),
  };
}

function stackFrames(stack: string | undefined): StackFrame[] {
  if (!stack) {
    return [];
  }
  const frames: StackFrame[] = [];
  for (const line of stack.split('\n')) {
    const frame = parseFrame(line);
    if (frame) {
      frames.push(frame);
    }
  }
  return frames.reverse();
}

function addTag(tags: Record<string, string>, key: string, value: unknown): void {
  if (value === undefined) {
    return;
  }
  if (typeof value === 'string' || typeof value === 'number' || value === null) {
    tags[key] = String(value);
  }
}

function buildTags(context: SentryErrorContext | undefined): Record<string, string> {
  const tags: Record<string, string> = {};
  addTag(tags, 'route_id', context?.routeId);
  addTag(tags, 'http_method', context?.method);
  addTag(tags, 'http_status', context?.status);
  addTag(tags, 'request_id', context?.requestId);
  addTag(tags, 'run_id', context?.runId);
  addTag(tags, 'job', context?.job);
  addTag(tags, 'channel_id', context?.channelId);
  addTag(tags, 'reason', context?.reason);
  addTag(tags, 'expected_revision', context?.expectedRevision);
  addTag(tags, 'applied_revision', context?.appliedRevision);
  return tags;
}

function pathOnly(path: string | undefined): string | undefined {
  if (!path) {
    return undefined;
  }
  const pathname = path.split(/[?#]/)[0];
  return pathname || undefined;
}

function buildEvent(
  error: unknown,
  context: SentryErrorContext | undefined,
  options: SentryClientOptions,
  eventId: string,
  now: () => number,
): Record<string, unknown> {
  const identity = errorIdentity(error);
  const transaction = pathOnly(context?.path);
  const event: Record<string, unknown> = {
    event_id: eventId,
    timestamp: new Date(now()).toISOString(),
    platform: 'node',
    level: 'error',
    environment: options.environment,
    release: options.release,
    tags: buildTags(context),
    exception: {
      values: [
        {
          type: identity.type,
          value: identity.value,
          stacktrace: { frames: stackFrames(errorStack(error)) },
        },
      ],
    },
  };
  if (transaction) {
    event.transaction = transaction;
  }
  return event;
}

function buildEnvelope(
  itemType: 'event' | 'check_in',
  payload: Record<string, unknown>,
  eventId: string,
  dsn: string,
  now: () => number,
): string {
  const header = {
    event_id: eventId,
    dsn,
    sent_at: new Date(now()).toISOString(),
  };
  const itemHeader = { type: itemType, content_type: 'application/json' };
  return `${JSON.stringify(header)}\n${JSON.stringify(itemHeader)}\n${JSON.stringify(payload)}`;
}

export function createSentryClient(options: SentryClientOptions): SentryClient {
  const parsed = parseDsn(options.dsn);
  const fetchImpl = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const generateId = options.generateId ?? (() => randomUUID().replaceAll('-', ''));
  const timeoutMs = options.timeoutMs ?? defaultTimeoutMs;
  const deliveries = new Set<Promise<void>>();

  function send(body: string): void {
    if (!parsed) {
      return;
    }
    const controller = new AbortController();
    const abortTimer = setTimeout(() => controller.abort(), timeoutMs);
    let attempt: Promise<unknown>;
    try {
      attempt = fetchImpl(parsed.endpoint, {
        method: 'POST',
        headers: {
          'content-type': envelopeContentType,
          'x-sentry-auth': `Sentry sentry_version=7, sentry_key=${parsed.publicKey}, sentry_client=freeflow/1.0`,
        },
        body,
        signal: controller.signal,
      });
    } catch {
      attempt = Promise.resolve();
    }
    const settled = Promise.resolve(attempt).then(
      () => undefined,
      () => undefined,
    );
    let raceTimer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => {
      raceTimer = setTimeout(resolve, timeoutMs);
    });
    const tracked = Promise.race([settled, timeout]).finally(() => {
      clearTimeout(abortTimer);
      if (raceTimer !== undefined) {
        clearTimeout(raceTimer);
      }
    });
    deliveries.add(tracked);
    void tracked.finally(() => {
      deliveries.delete(tracked);
    });
  }

  return {
    enabled: parsed !== null,
    captureException(error, context) {
      if (!parsed) {
        return;
      }
      try {
        const eventId = generateId();
        const event = buildEvent(error, context, options, eventId, now);
        send(buildEnvelope('event', event, eventId, parsed.dsn, now));
      } catch {
        return;
      }
    },
    beginCheckIn(monitorSlug) {
      const checkInId = generateId();
      if (!parsed) {
        return checkInId;
      }
      try {
        const payload = {
          check_in_id: checkInId,
          monitor_slug: monitorSlug,
          status: 'in_progress',
          environment: options.environment,
          release: options.release,
        };
        send(buildEnvelope('check_in', payload, checkInId, parsed.dsn, now));
      } catch {
        return checkInId;
      }
      return checkInId;
    },
    finishCheckIn(checkInId, monitorSlug, status, durationMs) {
      if (!parsed) {
        return;
      }
      try {
        const payload = {
          check_in_id: checkInId,
          monitor_slug: monitorSlug,
          status,
          duration: Number.isFinite(durationMs) ? durationMs / 1000 : 0,
          environment: options.environment,
          release: options.release,
        };
        send(buildEnvelope('check_in', payload, checkInId, parsed.dsn, now));
      } catch {
        return;
      }
    },
    async flush() {
      await Promise.allSettled([...deliveries]);
    },
  };
}
