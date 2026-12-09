import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import pg from 'pg';
import {
  CHANNEL_ID,
  CHANNEL_YOUTUBE_ID,
  HIPS_TAG,
  PUBLISHED_ROUTINE,
  PUBLISHED_ROUTINE_TITLE,
  REVIEW_CONCURRENCY_DRAFT_ROUTINE,
  REVIEW_BEGINNER_TAG,
  REVIEW_DRAFT_ROUTINE,
  REVIEW_MAT_TAG,
  REVIEW_MISSING_IDENTITY_ROUTINE,
  REVIEW_MOBILITY_TAG,
  REVIEW_NON_POSITIVE_DURATION_ROUTINE,
  REVIEW_REPEAT_DRAFT_ROUTINE,
  REVIEW_UNLINKED_CHANNEL_ROUTINE,
  REVIEW_WHITESPACE_TITLE_ROUTINE,
  UPPER_BODY_TAG,
} from '../../src/lib/catalog-fixture';
import { formatDuration } from '../../src/lib/catalog';
import { createAdminAccount, setAdminDisabled } from '../../src/lib/server/admin';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const seededAdmin = { email: 'admin@freeflow.test', password: 'freeflow-test-admin-password' };
const appOrigin = 'http://127.0.0.1:4173';
const e2eAdminPassword = 'freeflow-review-e2e-password';
const conflictMessage = 'This routine was changed by another administrator. Reload and try again.';
const missingTitleMessage = 'Enter an editorial title.';
const blockedPublicationMessage =
  'Publication blocked. Resolve the listed requirements and try again.';
const invalidTagMessage = 'Choose valid editorial tags.';

interface FreshDraft {
  id: string;
  youtubeVideoId: string;
  title: string;
  sourceTitle: string;
  durationSeconds: number;
}

interface Submission {
  url: string;
  fields: Record<string, string>;
}

async function queryRows(text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  try {
    const result = await pool.query(text, values);
    return result.rows as Record<string, unknown>[];
  } finally {
    await pool.end();
  }
}

function uniqueVideoId(): string {
  return `v${randomUUID().replaceAll('-', '').slice(0, 10)}`;
}

function uniqueToken(): string {
  return randomUUID().replaceAll('-', '').slice(0, 12);
}

async function insertFreshDraft(label: string): Promise<FreshDraft> {
  const id = randomUUID();
  const youtubeVideoId = uniqueVideoId();
  const title = `${label} ${uniqueToken()}`;
  const sourceTitle = `${label} Source ${uniqueToken()}`;
  const durationSeconds = 720;
  await queryRows(
    `INSERT INTO routines (
       id, youtube_video_id, channel_id, title, source_title, source_description,
       duration_seconds, status, source_status, classification
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft', 'available', 'clear')`,
    [
      id,
      youtubeVideoId,
      CHANNEL_ID,
      title,
      sourceTitle,
      'A deterministic review source description',
      durationSeconds,
    ],
  );
  return { id, youtubeVideoId, title, sourceTitle, durationSeconds };
}

async function routineState(routineId: string) {
  const rows = await queryRows('SELECT status, version, title FROM routines WHERE id = $1', [
    routineId,
  ]);
  return rows[0];
}

async function routineAuditActions(routineId: string): Promise<string[]> {
  const rows = await queryRows(
    'SELECT action FROM audit_events WHERE metadata::text LIKE $1 ORDER BY created_at ASC, ctid ASC',
    [`%${routineId}%`],
  );
  return rows.map((row) => String(row.action));
}

async function signInAs(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/admin/login');
  await page.getByLabel(/^email/i).fill(email);
  await page.getByLabel(/^password/i).fill(password);
  await Promise.all([
    page.waitForURL(/\/admin$/),
    page.getByRole('button', { name: 'Sign in' }).click(),
  ]);
}

async function signIn(page: Page): Promise<void> {
  await signInAs(page, seededAdmin.email, seededAdmin.password);
}

async function openRoutines(page: Page): Promise<void> {
  await signIn(page);
  const response = await page.goto('/admin/routines');
  expect(response?.status()).toBe(200);
}

async function openReview(page: Page, routineId: string): Promise<void> {
  await signIn(page);
  const response = await page.goto(`/admin/routines/${routineId}`);
  expect(response?.status()).toBe(200);
}

function reviewForm(page: Page): Locator {
  return page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Publish', exact: true }) });
}

function unpublishForm(page: Page): Locator {
  return page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Unpublish', exact: true }) });
}

function editorialTitleInput(page: Page): Locator {
  return reviewForm(page).getByLabel(/editorial title/i);
}

function versionInput(page: Page): Locator {
  return reviewForm(page).locator('input[name="version"]');
}

function bodyFocusGroup(page: Page): Locator {
  return page.getByRole('group', { name: /body focus/i });
}

async function submitAndWait(page: Page, button: Locator, routineId: string): Promise<number> {
  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === `/admin/routines/${routineId}`,
  );
  await button.click();
  const response = await responsePromise;
  return response.status();
}

async function submissionFor(page: Page, form: Locator, button: Locator): Promise<Submission> {
  const action =
    (await button.getAttribute('formaction')) ?? (await form.getAttribute('action')) ?? '';
  const fields = await form.evaluate((element) => {
    const data = new FormData(element as HTMLFormElement);
    const values: Record<string, string> = {};
    for (const [key, value] of data.entries()) {
      if (typeof value === 'string') {
        values[key] = value;
      }
    }
    return values;
  });
  return { url: new URL(action, page.url()).toString(), fields };
}

async function tabUntilFocused(page: Page, target: Locator, maximumSteps = 240): Promise<void> {
  for (let step = 0; step < maximumSteps; step += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) {
      return;
    }
    await page.keyboard.press('Tab');
  }
}

async function publicDetail(page: Page, routineId: string) {
  return page.goto(`/routines/${routineId}`);
}

test('lists seeded review routines with links, statuses and a safe blank-title fallback', async ({
  page,
}) => {
  await signIn(page);
  const routinesLink = page.getByRole('link', { name: 'Routines', exact: true });
  await expect(routinesLink).toBeVisible();
  await Promise.all([page.waitForURL(/\/admin\/routines$/), routinesLink.click()]);
  await expect(page).toHaveURL(/\/admin\/routines$/);

  for (const routine of [
    REVIEW_DRAFT_ROUTINE,
    REVIEW_REPEAT_DRAFT_ROUTINE,
    REVIEW_CONCURRENCY_DRAFT_ROUTINE,
  ]) {
    const link = page.getByRole('link', { name: routine.title });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', `/admin/routines/${routine.id}`);
    const item = page.getByRole('listitem').filter({ has: link });
    await expect(item).toContainText(/draft/i);
  }

  const fallbackLink = page.getByRole('link', { name: /Untitled draft/ });
  await expect(fallbackLink).toBeVisible();
  await expect(fallbackLink).toHaveAttribute(
    'href',
    `/admin/routines/${REVIEW_WHITESPACE_TITLE_ROUTINE.id}`,
  );
});

test('shows the official source preview for a seeded draft', async ({ page }) => {
  await openReview(page, REVIEW_DRAFT_ROUTINE.id);
  const main = page.getByRole('main');

  for (const groupName of [/body focus/i, /discipline/i, /experience level/i, /equipment/i]) {
    await expect(page.getByRole('group', { name: groupName })).toBeVisible();
  }
  await expect(
    bodyFocusGroup(page).getByRole('checkbox', { name: HIPS_TAG.name, exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('group', { name: /discipline/i })
      .getByRole('checkbox', { name: REVIEW_MOBILITY_TAG.name, exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('group', { name: /experience level/i })
      .getByRole('checkbox', { name: REVIEW_BEGINNER_TAG.name, exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('group', { name: /equipment/i })
      .getByRole('checkbox', { name: REVIEW_MAT_TAG.name, exact: true }),
  ).toBeVisible();

  await expect(main).toContainText(REVIEW_DRAFT_ROUTINE.sourceTitle ?? '');
  await expect(main).toContainText(REVIEW_DRAFT_ROUTINE.sourceDescription ?? '');
  await expect(main).toContainText(REVIEW_DRAFT_ROUTINE.channel);
  await expect(main).toContainText(CHANNEL_YOUTUBE_ID);
  await expect(main).toContainText(REVIEW_DRAFT_ROUTINE.youtubeVideoId);
  await expect(main).toContainText(formatDuration(REVIEW_DRAFT_ROUTINE.durationSeconds));
  await expect(main).toContainText(/clear/i);
  await expect(main).toContainText(/version\s*1/i);
  await expect(main).toContainText(/draft/i);

  const sourceLink = page.getByRole('link', { name: 'Open official YouTube source', exact: true });
  await expect(sourceLink).toHaveAttribute(
    'href',
    `https://www.youtube.com/watch?v=${REVIEW_DRAFT_ROUTINE.youtubeVideoId}`,
  );

  const unpublishVersion = unpublishForm(page).locator('input[name="version"]');
  await expect(unpublishVersion).toHaveAttribute('type', 'hidden');
  await expect(unpublishVersion).toHaveValue('1');
});

test('publishes a corrected title and body tag into public search, filtering and detail', async ({
  page,
}) => {
  const draft = await insertFreshDraft('Review Journey Draft');
  await openReview(page, draft.id);

  const form = reviewForm(page);
  await expect(form).toHaveAccessibleName(/.+/);
  const titleInput = editorialTitleInput(page);
  const correctedTitle = `Corrected Review Journey ${uniqueToken()}`;
  await titleInput.fill(correctedTitle);
  await bodyFocusGroup(page).getByRole('checkbox', { name: HIPS_TAG.name, exact: true }).check();
  await expect(versionInput(page)).toHaveValue('1');
  await expect(versionInput(page)).toHaveAttribute('type', 'hidden');

  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Publish', exact: true }),
    draft.id,
  );
  expect(status).toBeLessThan(400);

  await page.goto(`/admin/routines/${draft.id}`);
  await expect(page.getByRole('main')).toContainText(/published/i);
  await expect(page.getByRole('main')).toContainText(/version\s*2/i);
  await expect(page.getByRole('main')).toContainText('routine.published');

  const searchParams = new URLSearchParams({ q: correctedTitle });
  await page.goto(`/?${searchParams.toString()}`);
  const searchLink = page.getByRole('link', { name: correctedTitle, exact: true });
  await expect(searchLink).toBeVisible();
  await expect(searchLink).toHaveAttribute('href', `/routines/${draft.id}`);

  const bodyParams = new URLSearchParams({ q: correctedTitle, body: HIPS_TAG.slug });
  await page.goto(`/?${bodyParams.toString()}`);
  await expect(page.getByRole('link', { name: correctedTitle, exact: true })).toBeVisible();

  const detail = await publicDetail(page, draft.id);
  expect(detail?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(correctedTitle);
});

const invalidSeededDrafts = [
  { routine: REVIEW_WHITESPACE_TITLE_ROUTINE, message: missingTitleMessage },
  { routine: REVIEW_MISSING_IDENTITY_ROUTINE, message: blockedPublicationMessage },
  { routine: REVIEW_NON_POSITIVE_DURATION_ROUTINE, message: blockedPublicationMessage },
  { routine: REVIEW_UNLINKED_CHANNEL_ROUTINE, message: blockedPublicationMessage },
];

for (const { routine, message } of invalidSeededDrafts) {
  test(`blocks publication of the invalid seeded draft ${routine.id}`, async ({ page }) => {
    await openReview(page, routine.id);
    const form = reviewForm(page);
    await expect(versionInput(page)).toHaveValue('1');
    if (!routine.youtubeVideoId) {
      await expect(
        page.getByRole('link', { name: 'Open official YouTube source', exact: true }),
      ).toHaveCount(0);
    }

    const status = await submitAndWait(
      page,
      form.getByRole('button', { name: 'Publish', exact: true }),
      routine.id,
    );
    expect(status).toBeGreaterThanOrEqual(400);
    expect(status).toBeLessThan(500);
    const alert = page.getByRole('alert').first();
    await expect(alert).toBeVisible();
    await expect(alert).toHaveText(message);

    await page.goto(`/admin/routines/${routine.id}`);
    await expect(page.getByRole('main')).toContainText(/draft/i);
    await expect(versionInput(page)).toHaveValue('1');

    const response = await publicDetail(page, routine.id);
    expect(response?.status()).toBe(404);
    const body = (await response?.text()) ?? '';
    expect(body).not.toContain(routine.sourceTitle ?? '');
    const editorial = routine.title.trim();
    if (editorial) {
      expect(body).not.toContain(editorial);
    }
  });
}

test('focuses the invalid title or alert after a blocked publication', async ({ page }) => {
  await openReview(page, REVIEW_WHITESPACE_TITLE_ROUTINE.id);
  const status = await submitAndWait(
    page,
    reviewForm(page).getByRole('button', { name: 'Publish', exact: true }),
    REVIEW_WHITESPACE_TITLE_ROUTINE.id,
  );
  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);

  const titleInput = editorialTitleInput(page);
  await expect(titleInput).toHaveAttribute('aria-invalid', 'true');
  const describedBy = (await titleInput.getAttribute('aria-describedby')) ?? '';
  expect(describedBy).not.toBe('');
  const message = page.locator(`[id="${describedBy}"]`);
  await expect(message).toBeVisible();
  await expect(message).toHaveAttribute('role', 'alert');
  await expect(message).toHaveText(missingTitleMessage);
  const focusIsValid = await page.evaluate(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) {
      return false;
    }
    const invalid = document.querySelector('[aria-invalid="true"]');
    return active === invalid || active.getAttribute('role') === 'alert';
  });
  expect(focusIsValid).toBe(true);
});

test('keeps one public routine across publish, unpublish and publish', async ({ page }) => {
  const draft = await insertFreshDraft('Repeat Review Draft');
  await openReview(page, draft.id);
  const form = reviewForm(page);
  await bodyFocusGroup(page).getByRole('checkbox', { name: HIPS_TAG.name, exact: true }).check();
  const title = `Repeat Lifecycle ${uniqueToken()}`;
  await editorialTitleInput(page).fill(title);

  expect(
    await submitAndWait(page, form.getByRole('button', { name: 'Publish', exact: true }), draft.id),
  ).toBeLessThan(400);
  expect((await publicDetail(page, draft.id))?.status()).toBe(200);

  await page.goto(`/admin/routines/${draft.id}`);
  await expect(versionInput(page)).toHaveValue('2');
  expect(
    await submitAndWait(
      page,
      unpublishForm(page).getByRole('button', { name: 'Unpublish', exact: true }),
      draft.id,
    ),
  ).toBeLessThan(400);

  const hidden = await publicDetail(page, draft.id);
  expect(hidden?.status()).toBe(404);
  expect((await hidden?.text()) ?? '').not.toContain(title);

  await page.goto(`/admin/routines/${draft.id}`);
  await expect(versionInput(page)).toHaveValue('3');
  expect(
    await submitAndWait(
      page,
      reviewForm(page).getByRole('button', { name: 'Publish', exact: true }),
      draft.id,
    ),
  ).toBeLessThan(400);

  const publicSearch = await page.goto(`/?q=${encodeURIComponent(title)}`);
  expect(publicSearch?.status()).toBe(200);
  const links = page.getByRole('link', { name: title, exact: true });
  await expect(links).toHaveCount(1);
  expect((await publicDetail(page, draft.id))?.status()).toBe(200);
  const rows = await queryRows(
    'SELECT count(*)::int AS count FROM routines WHERE youtube_video_id = $1',
    [draft.youtubeVideoId],
  );
  expect(Number(rows[0]?.count)).toBe(1);
  expect(await routineAuditActions(draft.id)).toEqual([
    'routine.published',
    'routine.unpublished',
    'routine.published',
  ]);
});

test('requires a reload when a concurrent editor submits a stale version', async ({ browser }) => {
  const draft = await insertFreshDraft('Concurrent Review Draft');
  const firstContext = await browser.newContext();
  const secondContext = await browser.newContext();
  const firstPage = await firstContext.newPage();
  const secondPage = await secondContext.newPage();

  try {
    await openReview(firstPage, draft.id);
    await openReview(secondPage, draft.id);
    const firstTitle = `First Concurrent ${uniqueToken()}`;
    const secondTitle = `Second Concurrent ${uniqueToken()}`;

    await editorialTitleInput(firstPage).fill(firstTitle);
    await bodyFocusGroup(firstPage)
      .getByRole('checkbox', { name: HIPS_TAG.name, exact: true })
      .check();
    expect(
      await submitAndWait(
        firstPage,
        reviewForm(firstPage).getByRole('button', { name: 'Save changes', exact: true }),
        draft.id,
      ),
    ).toBeLessThan(400);

    await editorialTitleInput(secondPage).fill(secondTitle);
    const staleStatus = await submitAndWait(
      secondPage,
      reviewForm(secondPage).getByRole('button', { name: 'Save changes', exact: true }),
      draft.id,
    );
    expect(staleStatus).toBe(409);
    const alert = secondPage.getByRole('alert').first();
    await expect(alert).toBeVisible();
    await expect(alert).toHaveText(conflictMessage);

    await secondPage.goto(`/admin/routines/${draft.id}`);
    await expect(editorialTitleInput(secondPage)).toHaveValue(firstTitle);
    await expect(
      bodyFocusGroup(secondPage).getByRole('checkbox', { name: HIPS_TAG.name, exact: true }),
    ).toBeChecked();
    await expect(versionInput(secondPage)).toHaveValue('2');
  } finally {
    await firstContext.close();
    await secondContext.close();
  }
});

test('shows refreshed source metadata beside the published editorial title', async ({ page }) => {
  await openReview(page, PUBLISHED_ROUTINE.id);
  const main = page.getByRole('main');

  await expect(main).toContainText(PUBLISHED_ROUTINE_TITLE);
  await expect(main).toContainText(PUBLISHED_ROUTINE.sourceTitle ?? '');
  await expect(main).toContainText(PUBLISHED_ROUTINE.sourceDescription ?? '');
  await expect(main).toContainText(/published/i);
  await expect(main).toContainText(/clear/i);
  await expect(
    bodyFocusGroup(page).getByRole('checkbox', { name: UPPER_BODY_TAG.name, exact: true }),
  ).toBeChecked();

  const detail = await publicDetail(page, PUBLISHED_ROUTINE.id);
  expect(detail?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(PUBLISHED_ROUTINE_TITLE);
  await expect(page.getByRole('main')).not.toContainText(PUBLISHED_ROUTINE.sourceTitle ?? '');
});

test('review list and detail have no axe accessibility violations', async ({ page }) => {
  test.setTimeout(120_000);
  await openRoutines(page);
  const listResults = await new AxeBuilder({ page }).analyze();
  expect(listResults.violations).toEqual([]);

  await page.goto(`/admin/routines/${REVIEW_DRAFT_ROUTINE.id}`);
  const detailResults = await new AxeBuilder({ page }).analyze();
  expect(detailResults.violations).toEqual([]);
});

test('operates the review form with the keyboard and keeps visible focus', async ({ page }) => {
  test.setTimeout(120_000);
  const draft = await insertFreshDraft('Keyboard Review Draft');
  await openReview(page, draft.id);
  const titleInput = editorialTitleInput(page);
  const bodyCheckbox = bodyFocusGroup(page).getByRole('checkbox', {
    name: HIPS_TAG.name,
    exact: true,
  });
  const publishButton = reviewForm(page).getByRole('button', { name: 'Publish', exact: true });

  await tabUntilFocused(page, titleInput);
  await expect(titleInput).toBeFocused();
  const focusStyle = await titleInput.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      boxShadow: style.boxShadow,
    };
  });
  const visibleOutline = focusStyle.outlineStyle !== 'none' && focusStyle.outlineWidth !== '0px';
  expect(visibleOutline || focusStyle.boxShadow !== 'none').toBe(true);

  const title = `Keyboard Published ${uniqueToken()}`;
  await page.keyboard.type(title);
  await tabUntilFocused(page, bodyCheckbox);
  await expect(bodyCheckbox).toBeFocused();
  await page.keyboard.press(' ');
  await expect(bodyCheckbox).toBeChecked();
  await tabUntilFocused(page, publishButton);
  await expect(publishButton).toBeFocused();

  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === `/admin/routines/${draft.id}`,
  );
  await page.keyboard.press('Enter');
  expect((await responsePromise).status()).toBeLessThan(400);

  await page.goto(`/routines/${draft.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
});

test('review detail remains usable on a narrow viewport with minimum touch targets', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openReview(page, REVIEW_DRAFT_ROUTINE.id);
  const form = reviewForm(page);

  await expect(editorialTitleInput(page)).toBeVisible();
  await expect(bodyFocusGroup(page)).toBeVisible();
  await expect(form.getByRole('button', { name: 'Save changes', exact: true })).toBeVisible();
  await expect(form.getByRole('button', { name: 'Publish', exact: true })).toBeVisible();
  await expect(
    unpublishForm(page).getByRole('button', { name: 'Unpublish', exact: true }),
  ).toBeVisible();

  const controls = [
    editorialTitleInput(page),
    bodyFocusGroup(page).getByRole('checkbox', { name: HIPS_TAG.name, exact: true }),
    form.getByRole('button', { name: 'Save changes', exact: true }),
    form.getByRole('button', { name: 'Publish', exact: true }),
    unpublishForm(page).getByRole('button', { name: 'Unpublish', exact: true }),
  ];
  for (const control of controls) {
    const box = await control.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
  }
});

test('redirects an unauthenticated publication post to login without mutation', async ({
  page,
  request,
}) => {
  const draft = await insertFreshDraft('Anonymous Publish Draft');
  await openReview(page, draft.id);
  const submission = await submissionFor(
    page,
    reviewForm(page),
    reviewForm(page).getByRole('button', { name: 'Publish', exact: true }),
  );

  const response = await request.post(submission.url, {
    form: submission.fields,
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  expect(await routineState(draft.id)).toMatchObject({ status: 'draft', version: 1 });
  expect(await routineAuditActions(draft.id)).toEqual([]);
});

test('redirects a disabled admin publication post to login without mutation', async ({ page }) => {
  const draft = await insertFreshDraft('Disabled Publish Draft');
  const email = `review-disabled-${uniqueToken()}@freeflow.test`;
  await createAdminAccount(TEST_DATABASE_URL, { email, password: e2eAdminPassword });
  await signInAs(page, email, e2eAdminPassword);
  await page.goto(`/admin/routines/${draft.id}`);
  const submission = await submissionFor(
    page,
    reviewForm(page),
    reviewForm(page).getByRole('button', { name: 'Publish', exact: true }),
  );
  await setAdminDisabled(TEST_DATABASE_URL, email, true);

  const response = await page.request.post(submission.url, {
    form: submission.fields,
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  expect(await routineState(draft.id)).toMatchObject({ status: 'draft', version: 1 });
  expect(await routineAuditActions(draft.id)).toEqual([]);
});

test('rejects a tampered editorial tag selection without mutation', async ({ page }) => {
  const draft = await insertFreshDraft('Tampered Tag Draft');
  await openReview(page, draft.id);
  await bodyFocusGroup(page).getByRole('checkbox', { name: HIPS_TAG.name, exact: true }).check();
  const submission = await submissionFor(
    page,
    reviewForm(page),
    reviewForm(page).getByRole('button', { name: 'Save changes', exact: true }),
  );
  const tagField = Object.keys(submission.fields).find(
    (field) => submission.fields[field] === HIPS_TAG.id,
  );
  expect(tagField).toBeDefined();
  const tampered = { ...submission.fields, [tagField ?? 'tag']: randomUUID() };

  const response = await page.request.post(submission.url, {
    form: tampered,
    headers: { accept: 'text/html', origin: appOrigin },
  });

  expect(response.status()).toBeGreaterThanOrEqual(400);
  expect(response.status()).toBeLessThan(500);
  expect(await response.text()).toContain(invalidTagMessage);
  expect(await routineState(draft.id)).toMatchObject({
    status: 'draft',
    version: 1,
    title: draft.title,
  });
  expect(await routineAuditActions(draft.id)).toEqual([]);
});

test('rejects a tampered stale version with the conflict message and preserves data', async ({
  page,
}) => {
  const draft = await insertFreshDraft('Tampered Version Draft');
  await openReview(page, draft.id);
  const submission = await submissionFor(
    page,
    reviewForm(page),
    reviewForm(page).getByRole('button', { name: 'Save changes', exact: true }),
  );
  const tampered = {
    ...submission.fields,
    version: '999',
    title: `Tampered Stale ${uniqueToken()}`,
  };

  const response = await page.request.post(submission.url, {
    form: tampered,
    headers: { accept: 'text/html', origin: appOrigin },
  });

  expect(response.status()).toBe(409);
  expect(await response.text()).toContain(conflictMessage);
  expect(await routineState(draft.id)).toMatchObject({
    status: 'draft',
    version: 1,
    title: draft.title,
  });
  expect(await routineAuditActions(draft.id)).toEqual([]);
});

test('renders a corrected title containing markup as text after publication', async ({ page }) => {
  const draft = await insertFreshDraft('Markup Review Draft');
  await openReview(page, draft.id);
  await expect(editorialTitleInput(page)).toHaveValue(draft.title);
  const title = `<img src=x onerror="alert('review')"> Flow ${uniqueToken()}`;
  let dialogSeen = false;
  page.on('dialog', async (dialog) => {
    dialogSeen = true;
    await dialog.dismiss();
  });

  await editorialTitleInput(page).fill('');
  await editorialTitleInput(page).fill(title);
  await expect(editorialTitleInput(page)).toHaveValue(title);
  await bodyFocusGroup(page).getByRole('checkbox', { name: HIPS_TAG.name, exact: true }).check();
  expect(
    await submitAndWait(
      page,
      reviewForm(page).getByRole('button', { name: 'Publish', exact: true }),
      draft.id,
    ),
  ).toBeLessThan(400);

  const detail = await publicDetail(page, draft.id);
  expect(detail?.status()).toBe(200);
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveText(title);
  await expect(page.getByRole('main').locator('img')).toHaveCount(0);
  await expect(page.getByRole('main').locator('script')).toHaveCount(0);
  expect(dialogSeen).toBe(false);
});

test('records the last routine audit action after each lifecycle mutation', async ({ page }) => {
  const draft = await insertFreshDraft('Audit Review Draft');
  await openReview(page, draft.id);

  await editorialTitleInput(page).fill(`Audit Lifecycle ${uniqueToken()}`);
  await bodyFocusGroup(page).getByRole('checkbox', { name: HIPS_TAG.name, exact: true }).check();
  expect(
    await submitAndWait(
      page,
      reviewForm(page).getByRole('button', { name: 'Publish', exact: true }),
      draft.id,
    ),
  ).toBeLessThan(400);
  await page.goto(`/admin/routines/${draft.id}`);
  await expect(page.getByRole('main')).toContainText('routine.published');

  expect(
    await submitAndWait(
      page,
      unpublishForm(page).getByRole('button', { name: 'Unpublish', exact: true }),
      draft.id,
    ),
  ).toBeLessThan(400);
  await page.goto(`/admin/routines/${draft.id}`);
  await expect(page.getByRole('main')).toContainText('routine.unpublished');

  expect(await routineAuditActions(draft.id)).toEqual(['routine.published', 'routine.unpublished']);
});
