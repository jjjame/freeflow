import { expect } from 'vitest';

export interface SyncRunSummary {
  runId: string;
  channelId: string | null;
  status: 'completed' | 'failed' | 'skipped';
}

export function syncRuns(result: unknown): SyncRunSummary[] {
  const runs = (result as { runs?: SyncRunSummary[] }).runs;
  expect(Array.isArray(runs), 'SyncResult.runs').toBe(true);
  return runs ?? [];
}

export function runForChannel(result: unknown, channelId: string): SyncRunSummary {
  const run = syncRuns(result).find((entry) => entry.channelId === channelId);
  expect(run, `run for channel ${channelId}`).toBeDefined();
  return run as SyncRunSummary;
}
