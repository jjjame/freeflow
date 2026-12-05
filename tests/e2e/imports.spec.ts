import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const seededAdmin = { email: 'admin@freeflow.test', password: 'freeflow-test-admin-password' };

interface SyntheticIssue {
  sourceItemId: string;
  reasonCode: string;
  createdAt?: Date;
}

interface SyntheticRun {
  status: string;
  startedAt: Date;
  finishedAt: Date | null;
  issues?: SyntheticIssue[];
}

const createdRunIds: string[] = [];

test.describe.configure({ mode: 'serial' });

async function queryRows(text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  try {
    const result = await pool.query(text, values);
    return result.rows as Record<string, unknown>[];
  } finally {
    await pool.end();
  }
}

function uniqueToken(): string {
  return randomUUID().replaceAll('-', '').slice(0, 10);
}

function secondsAfter(base: Date, seconds: number): Date {
  return new Date(base.getTime() + seconds * 1000);
}

async function insertRun(run: SyntheticRun): Promise<string> {
  const id = randomUUID();
  await queryRows(
    `INSERT INTO import_runs (id, status, started_at, finished_at)
     VALUES ($1, $2, $3, $4)`,
    [id, run.status, run.startedAt, run.finishedAt],
  );
  for (const issue of run.issues ?? []) {
    await queryRows(
      `INSERT INTO import_issues (run_id, source_item_id, reason_code, created_at)
       VALUES ($1, $2, $3, $4)`,
      [id, issue.sourceItemId, issue.reasonCode, issue.createdAt ?? run.startedAt],
    );
  }
  createdRunIds.push(id);
  return id;
}

async function signIn(page: Page): Promise<void> {
  await page.goto('/admin/login');
  await page.getByLabel(/^email/i).fill(seededAdmin.email);
  await page.getByLabel(/^password/i).fill(seededAdmin.password);
  await Promise.all([
    page.waitForURL(/\/admin$/),
    page.getByRole('button', { name: 'Sign in' }).click(),
  ]);
}

async function openImports(page: Page): Promise<void> {
  await signIn(page);
  const importsLink = page.getByRole('link', { name: /import/i }).first();
  await expect(importsLink).toBeVisible();
  await expect(importsLink).toHaveAttribute('href', '/admin/imports');
  await Promise.all([page.waitForURL(/\/admin\/imports$/), importsLink.click()]);
  await expect(page).toHaveURL(/\/admin\/imports$/);
}

async function expectSemanticRunsTable(page: Page) {
  const table = page.getByRole('table').first();
  await expect(table).toBeVisible();
  const caption = table.locator('caption');
  await expect(caption).toBeVisible();
  await expect(caption).not.toHaveText('');
  await expect(table.locator('thead')).toHaveCount(1);
  await expect(table.locator('tbody')).toHaveCount(1);
  const scopes = await table
    .locator('th')
    .evaluateAll((headers) => headers.map((header) => header.getAttribute('scope')));
  expect(scopes.length).toBeGreaterThan(0);
  for (const scope of scopes) {
    expect(['col', 'row']).toContain(scope);
  }
  const region = page.locator('[role="region"][aria-labelledby]').filter({ has: table });
  await expect(region).toHaveCount(1);
  await expect(region).toHaveAttribute('tabindex', '0');
  const labelledBy = await region.getAttribute('aria-labelledby');
  expect(labelledBy).toBeTruthy();
  for (const id of (labelledBy ?? '').split(/\s+/).filter(Boolean)) {
    await expect(page.locator(`[id="${id}"]`)).toHaveCount(1);
  }
  return table;
}

test.beforeEach(async ({ browserName }) => {
  test.skip(
    browserName !== 'chromium',
    'import run bounds share one database across projects',
  );
  await queryRows('DELETE FROM import_runs');
});

test.afterEach(async () => {
  if (createdRunIds.length === 0) {
    return;
  }
  const runIds = createdRunIds.splice(0, createdRunIds.length);
  await queryRows('DELETE FROM import_runs WHERE id = ANY($1::uuid[])', [runIds]);
});

test('redirects an unauthenticated visitor from the import runs page', async ({ page, request }) => {
  const response = await request.get('/admin/imports', { maxRedirects: 0 });
  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');

  const pageResponse = await page.goto('/admin/imports');
  expect(pageResponse?.status()).toBe(200);
  await expect(page).toHaveURL(/\/admin\/login/);
});

test('shows bounded runs and issues through visible navigation with an accessible semantic table', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const token = uniqueToken();
  const completedIssue = `completed-${token}`;
  const failedIssue = `failed-${token}`;
  const maliciousIssue = `<img src=x onerror="window.__imports=1">-${token}`;
  const now = new Date();

  await insertRun({
    status: 'completed',
    startedAt: new Date('2088-12-31T23:58:00Z'),
    finishedAt: new Date('2089-01-01T00:02:00Z'),
    issues: [{ sourceItemId: completedIssue, reasonCode: 'invalid_metadata' }],
  });
  await insertRun({
    status: 'failed',
    startedAt: new Date(now.getTime() - 80_000),
    finishedAt: new Date(now.getTime() - 70_000),
    issues: [
      { sourceItemId: failedIssue, reasonCode: 'request_failed' },
      { sourceItemId: maliciousIssue, reasonCode: 'invalid_metadata' },
    ],
  });
  await insertRun({
    status: 'skipped',
    startedAt: new Date(now.getTime() - 60_000),
    finishedAt: new Date(now.getTime() - 59_000),
  });
  await insertRun({
    status: 'running',
    startedAt: new Date(now.getTime() - 50_000),
    finishedAt: null,
  });

  await openImports(page);
  const table = await expectSemanticRunsTable(page);
  const tableText = await table.innerText();

  expect(tableText).toMatch(/completed/i);
  expect(tableText).toMatch(/failed/i);
  expect(tableText).toMatch(/skipped/i);
  expect(tableText).toMatch(/running/i);
  expect(tableText).toMatch(/already\s+(?:running|active)/i);
  expect(tableText).toContain('2088');
  expect(tableText).toContain('2089');
  expect(tableText).toContain(completedIssue);
  expect(tableText).toContain(failedIssue);
  expect(tableText).toContain('request_failed');
  expect(tableText).toContain(maliciousIssue);
  await expect(table.locator('img[src="x"]')).toHaveCount(0);
  await expect(table.locator('script')).toHaveCount(0);

  const pageText = await page.locator('body').innerText();
  expect(pageText).not.toContain('YOUTUBE_API_KEY');
  expect(pageText).not.toContain('DATABASE_URL');
  expect(pageText).not.toContain('BETTER_AUTH_SECRET');
  expect(pageText).not.toContain('postgres://');

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('bounds the run list and the issues shown for one run', async ({ page }) => {
  test.setTimeout(120_000);
  const token = uniqueToken();
  const base = new Date('2100-01-01T00:00:00Z');
  const runMarkers: string[] = [];

  for (let index = 0; index < 27; index += 1) {
    const marker = `run-bound-${token}-${String(index).padStart(2, '0')}`;
    runMarkers.push(marker);
    await insertRun({
      status: 'failed',
      startedAt: secondsAfter(base, index),
      finishedAt: secondsAfter(base, index + 0.5),
      issues: [{ sourceItemId: marker, reasonCode: 'request_failed' }],
    });
  }

  const boundedIssueBase = new Date('2100-02-01T00:00:00Z');
  await insertRun({
    status: 'failed',
    startedAt: boundedIssueBase,
    finishedAt: secondsAfter(boundedIssueBase, 1),
    issues: Array.from({ length: 22 }, (_, index) => ({
      sourceItemId: `issue-bound-${token}-${String(index).padStart(2, '0')}`,
      reasonCode: 'request_failed',
      createdAt: secondsAfter(boundedIssueBase, index),
    })),
  });

  await openImports(page);
  await expectSemanticRunsTable(page);
  const bodyText = (await page.locator('body').textContent()) ?? '';

  expect(bodyText).toContain(runMarkers[26]);
  expect(bodyText).not.toContain(runMarkers[0]);
  const issueMarkers = new Set(bodyText.match(new RegExp(`issue-bound-${token}-\\d+`, 'g')) ?? []);
  expect(issueMarkers.size).toBeGreaterThan(0);
  expect(issueMarkers.size).toBeLessThanOrEqual(20);
});
