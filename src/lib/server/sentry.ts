import type { Logger } from './logger';

export type SentryCheckInStatus = 'ok' | 'error';

export interface SentryErrorContext {
  routeId?: string;
  method?: string;
  status?: number;
  requestId?: string;
  path?: string;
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

export function createSentryClient(options: SentryClientOptions): SentryClient {
  void options;
  throw new Error('not implemented');
}
