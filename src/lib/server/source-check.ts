import type { SourceStatus } from '../catalog';
import type { DatabaseSslMode } from './config';
import type { Logger } from './logger';
import type { YoutubeClient, YoutubeVideo } from './youtube';

export type SourceAvailabilityOutcome = 'available' | 'unavailable' | 'unknown';

export type SourceCheckFailure = 'request_failed' | 'invalid_metadata';

export interface SourceCheckResult {
  routineId: string;
  previousSourceStatus: SourceStatus;
  sourceStatus: SourceStatus;
  outcome: SourceAvailabilityOutcome;
  failure?: SourceCheckFailure;
}

export type SourceCheckErrorCode = 'forbidden' | 'not_found';

export class SourceCheckError extends Error {
  readonly code: SourceCheckErrorCode;

  constructor(code: SourceCheckErrorCode) {
    super(code);
    this.name = 'SourceCheckError';
    this.code = code;
  }
}

export interface RoutineSourceCheckOptions {
  databaseUrl: string;
  databaseSsl?: DatabaseSslMode;
  routineId: string;
  client: YoutubeClient;
  actorUserId?: string;
  logger?: Logger;
}

export interface SourceStatusCounts {
  available: number;
  unavailable: number;
}

export interface SourceCheckClientOptions {
  env?: Record<string, string | undefined>;
  client?: YoutubeClient;
  logger?: Logger;
}

export function classifySourceAvailability(
  requestedVideoId: string,
  videos: YoutubeVideo[] | undefined,
): SourceAvailabilityOutcome {
  throw new Error('Not implemented');
}

export async function checkRoutineSource(
  options: RoutineSourceCheckOptions,
): Promise<SourceCheckResult> {
  throw new Error('Not implemented');
}

export async function countSourceStatuses(
  databaseUrl: string,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<SourceStatusCounts> {
  throw new Error('Not implemented');
}

export function resolveSourceCheckClient(
  options: SourceCheckClientOptions = {},
): YoutubeClient | null {
  throw new Error('Not implemented');
}
