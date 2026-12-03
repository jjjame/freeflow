import journal from '../../../drizzle/meta/_journal.json';
import { expectedRevisionFromJournal } from './db/migrate';

export interface BuildInfo {
  branch: string | null;
  commit: string | null;
  expectedRevision: number;
}

export const expectedBuildRevision = expectedRevisionFromJournal(journal);

function trimmedOrNull(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function readBuildInfo(environment: Record<string, string | undefined>): BuildInfo {
  return {
    branch: trimmedOrNull(environment.RAILWAY_GIT_BRANCH),
    commit: trimmedOrNull(environment.RAILWAY_GIT_COMMIT_SHA),
    expectedRevision: expectedBuildRevision,
  };
}
