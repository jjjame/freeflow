import type { DatabaseSslMode } from './config';
import type { Logger } from './logger';
import type { YoutubeClient } from './youtube';

export type ImportRunStatus = 'completed' | 'failed';

export interface SyncOptions {
  databaseUrl: string;
  databaseSsl?: DatabaseSslMode;
  client: YoutubeClient;
  logger?: Logger;
}

export interface SyncResult {
  runId: string;
  status: ImportRunStatus;
}

export async function runSync(options: SyncOptions): Promise<SyncResult> {
  void options;
  throw new Error('not implemented');
}
