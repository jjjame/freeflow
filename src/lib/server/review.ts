import type { DatabaseSslMode } from './config';
import type { ReviewRoutine, ReviewRoutineSummary } from '../review';

export interface SaveReviewRoutineInput {
  routineId: string;
  expectedVersion: number;
  title: string;
  tagIds: string[];
  actorUserId: string;
}

export interface PublishRoutineInput {
  routineId: string;
  expectedVersion: number;
  title: string;
  tagIds: string[];
  actorUserId: string;
}

export interface UnpublishRoutineInput {
  routineId: string;
  expectedVersion: number;
  actorUserId: string;
}

export async function listReviewRoutines(
  databaseUrl: string,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<ReviewRoutineSummary[]> {
  void databaseUrl;
  void databaseSsl;
  throw new Error('Not implemented');
}

export async function getReviewRoutine(
  databaseUrl: string,
  routineId: string,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<ReviewRoutine | null> {
  void databaseUrl;
  void routineId;
  void databaseSsl;
  throw new Error('Not implemented');
}

export async function saveReviewRoutine(
  databaseUrl: string,
  input: SaveReviewRoutineInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<ReviewRoutine> {
  void databaseUrl;
  void input;
  void databaseSsl;
  throw new Error('Not implemented');
}

export async function publishRoutine(
  databaseUrl: string,
  input: PublishRoutineInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<ReviewRoutine> {
  void databaseUrl;
  void input;
  void databaseSsl;
  throw new Error('Not implemented');
}

export async function unpublishRoutine(
  databaseUrl: string,
  input: UnpublishRoutineInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<ReviewRoutine> {
  void databaseUrl;
  void input;
  void databaseSsl;
  throw new Error('Not implemented');
}
