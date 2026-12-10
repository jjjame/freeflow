import type { DatabaseSslMode } from './config';

export type ChannelDeletionErrorCode = 'invalid' | 'not_found' | 'retryable' | 'failed';

export class ChannelDeletionError extends Error {
  readonly code: ChannelDeletionErrorCode;

  constructor(code: ChannelDeletionErrorCode) {
    super(code);
    this.name = 'ChannelDeletionError';
    this.code = code;
  }
}

export interface ChannelDeletionRequestInput {
  channelId: string;
}

export interface ChannelDeletionConfirmation {
  channelId: string;
  youtubeChannelId: string;
  displayName: string;
}

export interface DeleteChannelInput {
  channelId: string;
  actorUserId: string;
}

export interface DeleteChannelResult {
  status: 'deleted' | 'absent';
  channelId: string;
  youtubeChannelId: string | null;
  displayName: string | null;
  deletedRoutineCount: number;
  deletedImportRunCount: number;
}

export async function requestChannelDelete(
  databaseUrl: string,
  input: ChannelDeletionRequestInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<ChannelDeletionConfirmation> {
  void databaseUrl;
  void input;
  void databaseSsl;
  throw new Error('Channel deletion request is not implemented');
}

export async function deleteChannel(
  databaseUrl: string,
  input: DeleteChannelInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<DeleteChannelResult> {
  void databaseUrl;
  void input;
  void databaseSsl;
  throw new Error('Channel deletion is not implemented');
}
