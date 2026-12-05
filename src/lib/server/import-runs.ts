import type { DatabaseSslMode } from './config';
import { getSharedPool } from './db/pool';

const runLimit = 25;
const issueLimit = 20;

export interface ImportRunIssue {
  sourceItemId: string;
  reasonCode: string;
}

export interface ImportRunSummary {
  id: string;
  status: string;
  startedAt: string;
  finishedAt: string | null;
  issues: ImportRunIssue[];
}

interface RunRow {
  id: string;
  status: string;
  started_at: Date;
  finished_at: Date | null;
}

interface IssueRow {
  run_id: string;
  source_item_id: string;
  reason_code: string;
}

export async function listImportRuns(
  databaseUrl: string,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<ImportRunSummary[]> {
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const runs = await pool.query<RunRow>(
    `SELECT id, status, started_at, finished_at
       FROM import_runs
      ORDER BY started_at DESC, id DESC
      LIMIT $1`,
    [runLimit],
  );
  const runIds = runs.rows.map((row) => row.id);
  if (runIds.length === 0) {
    return [];
  }
  const issues = await pool.query<IssueRow>(
    `SELECT run_id, source_item_id, reason_code
       FROM (
         SELECT run_id, source_item_id, reason_code,
                row_number() OVER (
                  PARTITION BY run_id
                  ORDER BY created_at ASC, id ASC
                ) AS position
           FROM import_issues
          WHERE run_id = ANY($1::uuid[])
       ) ranked
      WHERE position <= $2
      ORDER BY run_id, position`,
    [runIds, issueLimit],
  );
  const issuesByRun = new Map<string, ImportRunIssue[]>();
  for (const issue of issues.rows) {
    const list = issuesByRun.get(issue.run_id) ?? [];
    list.push({ sourceItemId: issue.source_item_id, reasonCode: issue.reason_code });
    issuesByRun.set(issue.run_id, list);
  }
  return runs.rows.map((row) => ({
    id: row.id,
    status: row.status,
    startedAt: row.started_at.toISOString(),
    finishedAt: row.finished_at === null ? null : row.finished_at.toISOString(),
    issues: issuesByRun.get(row.id) ?? [],
  }));
}
