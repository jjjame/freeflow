import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type APIResponse, type Locator, type Page } from '@playwright/test';
import pg from 'pg';
import type { Tag, TagKind } from '../../src/lib/taxonomy';
import { createAdminAccount, setAdminDisabled } from '../../src/lib/server/admin';
import { createTag } from '../../src/lib/server/taxonomy';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

test.describe.configure({ mode: 'serial' });

const seededAdmin = { email: 'admin@freeflow.test', password: 'freeflow-test-admin-password' };
const e2eAdminPassword = 'freeflow-channels-e2e-password';
const appOrigin = 'http://127.0.0.1:4173';
const invalidDefaultMessage = 'Choose valid default tags for each kind.';
const unknownChannelMessage = 'The channel could not be found.';
const disableChangedMessage = 'Channel disabled. Its published routines were unpublished.';
const disableUnchangedMessage = 'Channel is already disabled.';
const enableChangedMessage = 'Channel enabled. Existing routines stay unpublished until review.';
const invalidStatusMessage = 'The channel status could not be changed.';
const createdE2eChannelIds = new Set<string>();

let seededAdminIdPromise: Promise<string> | undefined;

function uniqueSuffix(): string {
  return randomUUID();
}

function uniqueYoutubeChannelId(): string {
  return `UC${randomUUID().replaceAll('-', '').slice(0, 22)}`;
}

function channelUrl(youtubeChannelId: string): string {
  return `https://www.youtube.com/channel/${youtubeChannelId}`;
}

function uniqueEmail(label: string): string {
  return `${label}-${randomUUID()}@freeflow.test`;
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

function seededAdminId(): Promise<string> {
  if (!seededAdminIdPromise) {
    seededAdminIdPromise = queryRows('SELECT id FROM users WHERE email = $1', [
      seededAdmin.email,
    ]).then((rows) => {
      const id = rows[0]?.id;
      if (!id) {
        throw new Error('The seeded admin account is required');
      }
      return String(id);
    });
  }
  return seededAdminIdPromise;
}

async function createFixtureTag(kind: TagKind, label: string, suffix: string): Promise<Tag> {
  return createTag(TEST_DATABASE_URL, {
    kind,
    name: `${label} ${suffix}`,
    actorUserId: await seededAdminId(),
  });
}

async function channelCount(youtubeChannelId: string): Promise<number> {
  const rows = await queryRows(
    'SELECT count(*)::int AS count FROM channels WHERE youtube_channel_id = $1',
    [youtubeChannelId],
  );
  return Number(rows[0]?.count);
}

async function channelIdFor(youtubeChannelId: string): Promise<string> {
  const rows = await queryRows('SELECT id FROM channels WHERE youtube_channel_id = $1', [
    youtubeChannelId,
  ]);
  const id = rows[0]?.id;
  if (!id) {
    throw new Error('The registered channel is required');
  }
  return String(id);
}

async function auditCountForYoutube(youtubeChannelId: string, action: string): Promise<number> {
  const rows = await queryRows(
    "SELECT count(*)::int AS count FROM audit_events WHERE action = $1 AND metadata->>'youtubeChannelId' = $2",
    [action, youtubeChannelId],
  );
  return Number(rows[0]?.count);
}

async function routineCountForChannel(channelId: string): Promise<number> {
  const rows = await queryRows(
    'SELECT count(*)::int AS count FROM routines WHERE channel_id = $1',
    [channelId],
  );
  return Number(rows[0]?.count);
}

async function importIssueCountForSource(sourceItemId: string): Promise<number> {
  const rows = await queryRows(
    'SELECT count(*)::int AS count FROM import_issues WHERE source_item_id = $1',
    [sourceItemId],
  );
  return Number(rows[0]?.count);
}

async function registrationAuditMetadata(
  youtubeChannelId: string,
): Promise<Record<string, unknown>> {
  const rows = await queryRows(
    "SELECT metadata FROM audit_events WHERE action = 'channel.registered' AND metadata->>'youtubeChannelId' = $1",
    [youtubeChannelId],
  );
  expect(rows).toHaveLength(1);
  return rows[0]?.metadata as Record<string, unknown>;
}

interface E2eChannelFixture {
  id: string;
  youtubeChannelId: string;
  displayName: string;
}

async function insertChannelFixture(): Promise<E2eChannelFixture> {
  const youtubeChannelId = uniqueYoutubeChannelId();
  const displayName = `Status Channel ${uniqueSuffix()}`;
  const rows = await queryRows(
    'INSERT INTO channels (youtube_channel_id, display_name) VALUES ($1, $2) RETURNING id',
    [youtubeChannelId, displayName],
  );
  const id = String(rows[0]?.id);
  createdE2eChannelIds.add(id);
  return { id, youtubeChannelId, displayName };
}

async function insertRoutineFixture(
  channelId: string,
  title: string,
  status: 'draft' | 'published' | 'unpublished' = 'published',
): Promise<string> {
  const videoId = `v${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  await queryRows(
    `INSERT INTO routines (
       youtube_video_id, channel_id, title, source_title, source_description,
       duration_seconds, status, source_status, classification, version
     ) VALUES ($1, $2, $3, $3, '', 600, $4, 'unavailable', 'clear', 1)`,
    [videoId, channelId, title, status],
  );
  return videoId;
}

function channelStatusFormFor(page: Page, channel: E2eChannelFixture): Locator {
  return page.getByRole('form', {
    name: `Channel status for ${channel.displayName} (${channel.youtubeChannelId})`,
    exact: true,
  });
}

async function submitInjectedChannelStatusForm(
  page: Page,
  channelId: string,
  enabled: string,
): Promise<number> {
  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/admin/channels',
  );
  await page.evaluate(
    ({ channelId: targetChannelId, enabled: targetEnabled }) => {
      const form = document.createElement('form');
      form.method = 'post';
      form.action = '?/setEnabled';
      const channelInput = document.createElement('input');
      channelInput.type = 'hidden';
      channelInput.name = 'channelId';
      channelInput.value = targetChannelId;
      const enabledInput = document.createElement('input');
      enabledInput.type = 'hidden';
      enabledInput.name = 'enabled';
      enabledInput.value = targetEnabled;
      form.append(channelInput, enabledInput);
      document.body.append(form);
      form.submit();
    },
    { channelId, enabled },
  );
  const response = await responsePromise;
  await page.waitForLoadState('domcontentloaded');
  return response.status();
}

async function channelEnabledState(channelId: string): Promise<boolean | undefined> {
  const rows = await queryRows('SELECT enabled FROM channels WHERE id = $1', [channelId]);
  return rows[0]?.enabled as boolean | undefined;
}

async function routineStatusesFor(
  channelId: string,
): Promise<Array<{ status: string; version: number }>> {
  const rows = await queryRows(
    'SELECT status, version FROM routines WHERE channel_id = $1 ORDER BY youtube_video_id',
    [channelId],
  );
  return rows.map((row) => ({
    status: String(row.status),
    version: Number(row.version),
  }));
}

test.afterEach(async () => {
  const channelIds = [...createdE2eChannelIds];
  createdE2eChannelIds.clear();
  if (channelIds.length === 0) {
    return;
  }
  await queryRows(
    `DELETE FROM routine_tags
      WHERE routine_id IN (SELECT id FROM routines WHERE channel_id = ANY($1::uuid[]))`,
    [channelIds],
  );
  await queryRows('DELETE FROM routines WHERE channel_id = ANY($1::uuid[])', [channelIds]);
  await queryRows('DELETE FROM channel_default_tags WHERE channel_id = ANY($1::uuid[])', [
    channelIds,
  ]);
  await queryRows("DELETE FROM audit_events WHERE metadata->>'channelId' = ANY($1::text[])", [
    channelIds,
  ]);
  await queryRows('DELETE FROM channels WHERE id = ANY($1::uuid[])', [channelIds]);
});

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

async function openChannels(page: Page): Promise<void> {
  await signIn(page);
  const response = await page.goto('/admin/channels');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Channel allowlist', exact: true })).toBeVisible();
}

function registerForm(page: Page): Locator {
  return page.getByRole('form', { name: 'Allowlist channel', exact: true });
}

function channelItem(page: Page, displayName: string): Locator {
  return page
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: displayName, exact: true }) });
}

function updateFormFor(page: Page, displayName: string): Locator {
  return channelItem(page, displayName)
    .getByRole('form')
    .filter({ has: page.getByRole('button', { name: 'Save defaults', exact: true }) });
}

function defaultGroup(form: Locator, name: string): Locator {
  return form.getByRole('group', { name, exact: true });
}

async function submitAndWait(page: Page, button: Locator): Promise<number> {
  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/admin/channels',
  );
  await button.click();
  const response = await responsePromise;
  return response.status();
}

async function fillUrlRegistration(
  page: Page,
  youtubeChannelId: string,
  displayName: string,
): Promise<void> {
  const form = registerForm(page);
  await form.getByLabel('YouTube channel URL', { exact: true }).fill(channelUrl(youtubeChannelId));
  await form.getByLabel('Display name', { exact: true }).fill(displayName);
}

async function openManualEntry(page: Page): Promise<Locator> {
  const form = registerForm(page);
  const manualInput = form.getByLabel('YouTube channel ID', { exact: true });
  if (!(await manualInput.isVisible())) {
    await form.getByText('Register with a channel ID', { exact: true }).click();
  }
  await expect(manualInput).toBeVisible();
  return manualInput;
}

async function fillManualRegistration(
  page: Page,
  youtubeChannelId: string,
  displayName: string,
): Promise<void> {
  const form = registerForm(page);
  const manualInput = await openManualEntry(page);
  await manualInput.fill(youtubeChannelId);
  await form.getByLabel('Display name', { exact: true }).fill(displayName);
}

async function expectValidationAlert(page: Page): Promise<Locator> {
  const alert = page.locator('#channels-error');
  await expect(alert).toHaveAttribute('role', 'alert');
  await expect(alert).toHaveAttribute('tabindex', '-1');
  await expect(alert).toBeFocused();
  await expect(alert).not.toHaveText('');
  return alert;
}

async function postRegister(
  page: Page,
  form: Record<string, string>,
  origin = appOrigin,
): Promise<APIResponse> {
  return page.request.post('/admin/channels?/register', {
    form,
    headers: { accept: 'text/html', origin },
    maxRedirects: 0,
  });
}

async function checkDefault(form: Locator, groupName: string, tagName: string): Promise<void> {
  await defaultGroup(form, groupName).getByRole('checkbox', { name: tagName, exact: true }).check();
}

async function tabUntilFocused(page: Page, target: Locator, maximumSteps = 500): Promise<void> {
  for (let step = 0; step < maximumSteps; step += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) {
      return;
    }
    await page.keyboard.press('Tab');
  }
}

test('redirects an unauthenticated visitor away from channel management', async ({
  page,
  request,
}) => {
  const response = await request.get('/admin/channels', { maxRedirects: 0 });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');

  const pageResponse = await page.goto('/admin/channels');
  expect(pageResponse?.status()).toBe(200);
  await expect(page).toHaveURL(/\/admin\/login/);
});

test('renders the channel allowlist form with labelled default groups and tag checkboxes', async ({
  page,
}) => {
  const suffix = uniqueSuffix();
  const bodyTag = await createFixtureTag('body_focus', 'Form Body', suffix);
  const disciplineTag = await createFixtureTag('discipline', 'Form Discipline', suffix);
  const experienceTag = await createFixtureTag('experience_level', 'Form Experience', suffix);
  const equipmentTag = await createFixtureTag('equipment', 'Form Equipment', suffix);

  await openChannels(page);
  const form = registerForm(page);
  const urlInput = form.getByLabel('YouTube channel URL', { exact: true });
  const displayNameInput = form.getByLabel('Display name', { exact: true });
  await expect(urlInput).toBeVisible();
  await expect(urlInput).toHaveAttribute('name', 'channelInput');
  await expect(displayNameInput).toBeVisible();
  await expect(displayNameInput).toHaveAttribute('name', 'displayName');
  await expect(displayNameInput).toHaveJSProperty('required', true);
  await expect(form.getByText('Register with a channel ID', { exact: true })).toBeVisible();
  const manualInput = await openManualEntry(page);
  await expect(manualInput).toHaveAttribute('name', 'manualChannelId');
  await expect(defaultGroup(form, 'Body focus defaults')).toBeVisible();
  await expect(defaultGroup(form, 'Discipline defaults')).toBeVisible();
  await expect(defaultGroup(form, 'Experience level defaults')).toBeVisible();
  await expect(defaultGroup(form, 'Equipment defaults')).toBeVisible();
  await expect(form.getByRole('button', { name: 'Allowlist channel', exact: true })).toBeVisible();

  const expectedCheckboxes = [
    { group: 'Body focus defaults', name: 'body_focus', tag: bodyTag },
    { group: 'Discipline defaults', name: 'discipline', tag: disciplineTag },
    { group: 'Experience level defaults', name: 'experience_level', tag: experienceTag },
    { group: 'Equipment defaults', name: 'equipment', tag: equipmentTag },
  ];
  for (const expected of expectedCheckboxes) {
    const checkbox = defaultGroup(form, expected.group).getByRole('checkbox', {
      name: expected.tag.name,
      exact: true,
    });
    await expect(checkbox).toHaveAttribute('name', expected.name);
    await expect(checkbox).toHaveAttribute('value', expected.tag.id);
  }
});

test('registers an allowlisted channel with defaults and audits the result', async ({ page }) => {
  const suffix = uniqueSuffix();
  const bodyTag = await createFixtureTag('body_focus', 'Register Body', suffix);
  const equipmentTag = await createFixtureTag('equipment', 'Register Equipment', suffix);
  const youtubeChannelId = uniqueYoutubeChannelId();
  const displayName = `Registered Channel ${suffix}`;

  await openChannels(page);
  const form = registerForm(page);
  await fillUrlRegistration(page, youtubeChannelId, displayName);
  await checkDefault(form, 'Body focus defaults', bodyTag.name);
  await checkDefault(form, 'Equipment defaults', equipmentTag.name);
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Allowlist channel', exact: true }),
  );

  expect(status).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: displayName, exact: true })).toBeVisible();
  const item = channelItem(page, displayName);
  await expect(item).toHaveCount(1);
  await expect(
    item.getByText(`YouTube channel ID: ${youtubeChannelId}`, { exact: true }),
  ).toBeVisible();
  await expect(item.getByText('Status: Enabled', { exact: true })).toBeVisible();
  await expect(
    item.locator('input[name="channelInput"], input[name="manualChannelId"]'),
  ).toHaveCount(0);
  await expect(item.getByText(/Last audited: channel\.registered/)).toBeVisible();
  const updateForm = updateFormFor(page, displayName);
  await expect(updateForm).toBeVisible();

  const channelId = await channelIdFor(youtubeChannelId);
  await expect(updateForm.locator('input[name="channelId"]')).toHaveValue(channelId);
  const updateBodyCheckbox = defaultGroup(updateForm, 'Body focus defaults').getByRole('checkbox', {
    name: bodyTag.name,
    exact: true,
  });
  await expect(updateBodyCheckbox).toHaveAttribute('name', 'body_focus');
  await expect(updateBodyCheckbox).toHaveAttribute('value', bodyTag.id);
  await expect(updateBodyCheckbox).toBeChecked();
  await expect(
    defaultGroup(updateForm, 'Equipment defaults').getByRole('checkbox', {
      name: equipmentTag.name,
      exact: true,
    }),
  ).toBeChecked();

  const channels = await queryRows(
    'SELECT id, display_name FROM channels WHERE youtube_channel_id = $1',
    [youtubeChannelId],
  );
  expect(channels).toHaveLength(1);
  expect(channels[0]?.display_name).toBe(displayName);
  const defaults = await queryRows(
    'SELECT tag_id, kind FROM channel_default_tags WHERE channel_id = $1 ORDER BY tag_id',
    [channelId],
  );
  expect(defaults).toHaveLength(2);
  expect(defaults).toEqual(
    expect.arrayContaining([
      { tag_id: bodyTag.id, kind: 'body_focus' },
      { tag_id: equipmentTag.id, kind: 'equipment' },
    ]),
  );

  const events = await queryRows(
    "SELECT metadata FROM audit_events WHERE action = 'channel.registered' AND metadata->>'channelId' = $1",
    [channelId],
  );
  expect(events).toHaveLength(1);
  const metadata = events[0]?.metadata as {
    youtubeChannelId: string;
    method: string;
    defaults: Array<{ kind: string; tagId: string; tagName: string }>;
  };
  expect(metadata.youtubeChannelId).toBe(youtubeChannelId);
  expect(metadata.method).toBe('lookup-single');
  expect(metadata.defaults).toEqual(
    expect.arrayContaining([
      { kind: 'body_focus', tagId: bodyTag.id, tagName: bodyTag.name },
      { kind: 'equipment', tagId: equipmentTag.id, tagName: equipmentTag.name },
    ]),
  );
  const serialised = JSON.stringify(metadata);
  expect(serialised).not.toContain(channelUrl(youtubeChannelId));
  expect(serialised).not.toContain(TEST_DATABASE_URL);
  expect(serialised).not.toContain(seededAdmin.password);
  expect(await routineCountForChannel(channelId)).toBe(0);
  expect(await importIssueCountForSource(youtubeChannelId)).toBe(0);
});

test('rejects a duplicate channel id, names the existing channel and creates nothing', async ({
  page,
}) => {
  const suffix = uniqueSuffix();
  const youtubeChannelId = uniqueYoutubeChannelId();
  const existingDisplayName = `Duplicate Existing ${suffix}`;
  const secondDisplayName = `Duplicate Second ${suffix}`;

  await openChannels(page);
  const firstForm = registerForm(page);
  await fillUrlRegistration(page, youtubeChannelId, existingDisplayName);
  const firstStatus = await submitAndWait(
    page,
    firstForm.getByRole('button', { name: 'Allowlist channel', exact: true }),
  );
  expect(firstStatus).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: existingDisplayName, exact: true })).toBeVisible();

  const secondForm = registerForm(page);
  await fillUrlRegistration(page, youtubeChannelId, secondDisplayName);
  const duplicateStatus = await submitAndWait(
    page,
    secondForm.getByRole('button', { name: 'Allowlist channel', exact: true }),
  );

  expect(duplicateStatus).toBeGreaterThanOrEqual(400);
  expect(duplicateStatus).toBeLessThan(500);
  const alert = await expectValidationAlert(page);
  await expect(alert).toContainText(existingDisplayName);
  const channelIdInput = registerForm(page).getByLabel('YouTube channel URL', { exact: true });
  await expect(channelIdInput).toHaveAttribute('aria-invalid', 'true');
  await expect(channelIdInput).toHaveAttribute('aria-describedby', /channels-error/);
  await expect(channelIdInput).toHaveValue(channelUrl(youtubeChannelId));
  expect(await channelCount(youtubeChannelId)).toBe(1);
  expect(await auditCountForYoutube(youtubeChannelId, 'channel.registered')).toBe(1);
});

test('rejects a malformed channel id URL and focuses the error alert', async ({ page }) => {
  const suffix = uniqueSuffix();
  const bodyTag = await createFixtureTag('body_focus', 'Invalid Id Body', suffix);
  const submittedUrl = 'https://youtube.com/channel/UCshort';

  await openChannels(page);
  const form = registerForm(page);
  await form.getByLabel('YouTube channel URL', { exact: true }).fill(submittedUrl);
  await form.getByLabel('Display name', { exact: true }).fill(`Invalid Channel ${suffix}`);
  await checkDefault(form, 'Body focus defaults', bodyTag.name);
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Allowlist channel', exact: true }),
  );

  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
  await expectValidationAlert(page);
  const channelIdInput = registerForm(page).getByLabel('YouTube channel URL', { exact: true });
  await expect(channelIdInput).toHaveAttribute('aria-invalid', 'true');
  await expect(channelIdInput).toHaveAttribute('aria-describedby', /channels-error/);
  await expect(channelIdInput).toHaveValue(submittedUrl);
  expect(await channelCount('UCshort')).toBe(0);
});

test('rejects a whitespace-only display name and preserves the submitted values', async ({
  page,
}) => {
  const suffix = uniqueSuffix();
  const bodyTag = await createFixtureTag('body_focus', 'Missing Name Body', suffix);
  const youtubeChannelId = uniqueYoutubeChannelId();
  const submittedUrl = channelUrl(youtubeChannelId);
  const submittedDisplayName = '   ';

  await openChannels(page);
  const form = registerForm(page);
  await form.getByLabel('YouTube channel URL', { exact: true }).fill(submittedUrl);
  await form.getByLabel('Display name', { exact: true }).fill(submittedDisplayName);
  await checkDefault(form, 'Body focus defaults', bodyTag.name);
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Allowlist channel', exact: true }),
  );

  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
  await expectValidationAlert(page);
  const refreshedForm = registerForm(page);
  const displayNameInput = refreshedForm.getByLabel('Display name', { exact: true });
  await expect(displayNameInput).toHaveAttribute('aria-invalid', 'true');
  await expect(displayNameInput).toHaveAttribute('aria-describedby', /channels-error/);
  await expect(displayNameInput).toHaveValue(submittedDisplayName);
  await expect(refreshedForm.getByLabel('YouTube channel URL', { exact: true })).toHaveValue(
    submittedUrl,
  );
  expect(await channelCount(youtubeChannelId)).toBe(0);
});

test('shows a validation message for empty input and preserves the display name', async ({
  page,
}) => {
  const suffix = uniqueSuffix();
  const displayName = `Empty Input ${suffix}`;
  await openChannels(page);

  const response = await postRegister(page, {
    channelInput: '',
    manualChannelId: '',
    displayName,
  });

  expect(response.status()).toBe(400);
  const html = await response.text();
  expect(html).toContain('id="channels-error"');
  expect(html).toContain('role="alert"');
  expect(html).toContain(`value="${displayName}"`);
  expect(await channelCount('')).toBe(0);
});

test('rejects a whitespace-only channel URL and preserves the submitted values', async ({
  page,
}) => {
  const suffix = uniqueSuffix();
  const displayName = `Whitespace Url ${suffix}`;
  const submittedUrl = '   ';

  await openChannels(page);
  const form = registerForm(page);
  await form.getByLabel('YouTube channel URL', { exact: true }).fill(submittedUrl);
  await form.getByLabel('Display name', { exact: true }).fill(displayName);
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Allowlist channel', exact: true }),
  );

  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
  await expectValidationAlert(page);
  const refreshedForm = registerForm(page);
  await expect(refreshedForm.getByLabel('YouTube channel URL', { exact: true })).toHaveValue(
    submittedUrl,
  );
  await expect(refreshedForm.getByLabel('Display name', { exact: true })).toHaveValue(displayName);
});

test('rejects an unsupported channel URL and preserves the submitted values', async ({ page }) => {
  const suffix = uniqueSuffix();
  const displayName = `Unsupported Url ${suffix}`;
  const submittedUrl = 'https://youtube.com/@some-handle';

  await openChannels(page);
  const form = registerForm(page);
  await form.getByLabel('YouTube channel URL', { exact: true }).fill(submittedUrl);
  await form.getByLabel('Display name', { exact: true }).fill(displayName);
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Allowlist channel', exact: true }),
  );

  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
  await expectValidationAlert(page);
  const refreshedForm = registerForm(page);
  const urlInput = refreshedForm.getByLabel('YouTube channel URL', { exact: true });
  await expect(urlInput).toHaveAttribute('aria-invalid', 'true');
  await expect(urlInput).toHaveValue(submittedUrl);
  await expect(refreshedForm.getByLabel('Display name', { exact: true })).toHaveValue(displayName);
});

test('rejects both channel fields when both are filled and preserves the values', async ({
  page,
}) => {
  const suffix = uniqueSuffix();
  const displayName = `Both Fields ${suffix}`;
  const urlChannelId = uniqueYoutubeChannelId();
  const manualChannelId = uniqueYoutubeChannelId();

  await openChannels(page);
  const form = registerForm(page);
  const manualInput = await openManualEntry(page);
  await form.getByLabel('YouTube channel URL', { exact: true }).fill(channelUrl(urlChannelId));
  await manualInput.fill(manualChannelId);
  await form.getByLabel('Display name', { exact: true }).fill(displayName);
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Allowlist channel', exact: true }),
  );

  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
  await expectValidationAlert(page);
  const refreshedForm = registerForm(page);
  await expect(refreshedForm.getByLabel('YouTube channel URL', { exact: true })).toHaveValue(
    channelUrl(urlChannelId),
  );
  await expect(await openManualEntry(page)).toHaveValue(manualChannelId);
  await expect(refreshedForm.getByLabel('Display name', { exact: true })).toHaveValue(displayName);
  expect(await channelCount(urlChannelId)).toBe(0);
  expect(await channelCount(manualChannelId)).toBe(0);
});

test('directs a bare channel id in the URL field to manual entry', async ({ page }) => {
  const suffix = uniqueSuffix();
  const displayName = `Bare Id ${suffix}`;
  const youtubeChannelId = uniqueYoutubeChannelId();

  await openChannels(page);
  const form = registerForm(page);
  await form.getByLabel('YouTube channel URL', { exact: true }).fill(youtubeChannelId);
  await form.getByLabel('Display name', { exact: true }).fill(displayName);
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Allowlist channel', exact: true }),
  );

  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
  const alert = await expectValidationAlert(page);
  await expect(alert).toHaveText(/channel id/i);
  const refreshedForm = registerForm(page);
  await expect(refreshedForm.getByLabel('YouTube channel URL', { exact: true })).toHaveValue(
    youtubeChannelId,
  );
  await expect(
    refreshedForm.getByText('Register with a channel ID', { exact: true }),
  ).toBeVisible();
  expect(await channelCount(youtubeChannelId)).toBe(0);
});

test('rejects a malformed manual channel id and preserves the submitted values', async ({
  page,
}) => {
  const suffix = uniqueSuffix();
  const displayName = `Manual Malformed ${suffix}`;
  const submittedChannelId = 'UCshort';

  await openChannels(page);
  const form = registerForm(page);
  const manualInput = await openManualEntry(page);
  await manualInput.fill(submittedChannelId);
  await form.getByLabel('Display name', { exact: true }).fill(displayName);
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Allowlist channel', exact: true }),
  );

  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
  await expectValidationAlert(page);
  const refreshedManualInput = await openManualEntry(page);
  await expect(refreshedManualInput).toHaveAttribute('aria-invalid', 'true');
  await expect(refreshedManualInput).toHaveValue(submittedChannelId);
  await expect(registerForm(page).getByLabel('Display name', { exact: true })).toHaveValue(
    displayName,
  );
  expect(await channelCount(submittedChannelId)).toBe(0);
});

test('rejects a manual channel id with a whitespace-only display name and preserves both values', async ({
  page,
}) => {
  const youtubeChannelId = uniqueYoutubeChannelId();
  const submittedDisplayName = '   ';

  await openChannels(page);
  const form = registerForm(page);
  const manualInput = await openManualEntry(page);
  await manualInput.fill(youtubeChannelId);
  await form.getByLabel('Display name', { exact: true }).fill(submittedDisplayName);
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Allowlist channel', exact: true }),
  );

  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
  await expectValidationAlert(page);
  const refreshedManualInput = await openManualEntry(page);
  await expect(refreshedManualInput).toHaveValue(youtubeChannelId);
  const displayNameInput = registerForm(page).getByLabel('Display name', { exact: true });
  await expect(displayNameInput).toHaveAttribute('aria-invalid', 'true');
  await expect(displayNameInput).toHaveAttribute('aria-describedby', /channels-error/);
  await expect(displayNameInput).toHaveValue(submittedDisplayName);
  expect(await channelCount(youtubeChannelId)).toBe(0);
  expect(await auditCountForYoutube(youtubeChannelId, 'channel.registered')).toBe(0);
});

test('registers a channel through the manual disclosure and audits the manual method', async ({
  page,
}) => {
  const suffix = uniqueSuffix();
  const youtubeChannelId = uniqueYoutubeChannelId();
  const displayName = `Manual Registered ${suffix}`;

  await openChannels(page);
  const form = registerForm(page);
  const manualInput = await openManualEntry(page);
  await manualInput.fill(youtubeChannelId);
  await form.getByLabel('Display name', { exact: true }).fill(displayName);
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Allowlist channel', exact: true }),
  );

  expect(status).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: displayName, exact: true })).toBeVisible();
  const item = channelItem(page, displayName);
  await expect(item).toHaveCount(1);
  await expect(
    item.getByText(`YouTube channel ID: ${youtubeChannelId}`, { exact: true }),
  ).toBeVisible();
  expect(await channelCount(youtubeChannelId)).toBe(1);
  const metadata = await registrationAuditMetadata(youtubeChannelId);
  expect(metadata.method).toBe('manual');
  const channelId = await channelIdFor(youtubeChannelId);
  expect(await routineCountForChannel(channelId)).toBe(0);
  expect(await importIssueCountForSource(youtubeChannelId)).toBe(0);
});

test('rejects a foreign-origin registration post with 403 and creates nothing', async ({
  page,
}) => {
  const suffix = uniqueSuffix();
  const youtubeChannelId = uniqueYoutubeChannelId();
  const displayName = `Foreign Origin ${suffix}`;

  await openChannels(page);
  const response = await postRegister(
    page,
    { channelInput: channelUrl(youtubeChannelId), displayName },
    'https://evil.example',
  );

  expect(response.status()).toBe(403);
  expect(await channelCount(youtubeChannelId)).toBe(0);
  expect(await auditCountForYoutube(youtubeChannelId, 'channel.registered')).toBe(0);
});

test('creates one channel and one audit for a rapid repeated registration', async ({ page }) => {
  const suffix = uniqueSuffix();
  const youtubeChannelId = uniqueYoutubeChannelId();
  const displayName = `Rapid Repeat ${suffix}`;

  await openChannels(page);
  const form = { channelInput: channelUrl(youtubeChannelId), displayName };
  const responses = await Promise.all([postRegister(page, form), postRegister(page, form)]);
  const statuses = responses.map((response) => response.status()).sort((a, b) => a - b);

  expect(statuses).toEqual([303, 400]);
  expect(await channelCount(youtubeChannelId)).toBe(1);
  expect(await auditCountForYoutube(youtubeChannelId, 'channel.registered')).toBe(1);
});

test('rejects a cross-kind default tag submitted through the register action', async ({ page }) => {
  const suffix = uniqueSuffix();
  const disciplineTag = await createFixtureTag('discipline', 'Tampered Discipline', suffix);
  const youtubeChannelId = uniqueYoutubeChannelId();
  await openChannels(page);

  const response = await postRegister(page, {
    channelInput: channelUrl(youtubeChannelId),
    displayName: `Cross Kind Channel ${suffix}`,
    body_focus: disciplineTag.id,
  });

  const status = response.status();
  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
  expect(await response.text()).toContain(invalidDefaultMessage);
  expect(await channelCount(youtubeChannelId)).toBe(0);
});

test('rejects an update for an unknown channel with the stable message', async ({ page }) => {
  const suffix = uniqueSuffix();
  const equipmentTag = await createFixtureTag('equipment', 'Unknown Channel Equipment', suffix);
  await openChannels(page);

  const response = await page.request.post('/admin/channels?/update', {
    form: { channelId: randomUUID(), equipment: equipmentTag.id },
    headers: { accept: 'text/html', origin: appOrigin },
  });

  const status = response.status();
  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
  expect(await response.text()).toContain(unknownChannelMessage);
});

test('redirects an unauthenticated register post to login without writing a channel', async ({
  request,
}) => {
  const suffix = uniqueSuffix();
  const youtubeChannelId = uniqueYoutubeChannelId();
  const response = await request.post('/admin/channels?/register', {
    form: {
      channelInput: channelUrl(youtubeChannelId),
      displayName: `Anonymous Channel ${suffix}`,
    },
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  expect(await channelCount(youtubeChannelId)).toBe(0);
  expect(await auditCountForYoutube(youtubeChannelId, 'channel.registered')).toBe(0);
});

test('redirects a disabled admin register post to login without writing a channel', async ({
  page,
}) => {
  const suffix = uniqueSuffix();
  const email = uniqueEmail('channels-disabled');
  await createAdminAccount(TEST_DATABASE_URL, { email, password: e2eAdminPassword });
  await signInAs(page, email, e2eAdminPassword);
  await setAdminDisabled(TEST_DATABASE_URL, email, true);
  const youtubeChannelId = uniqueYoutubeChannelId();

  const pageResponse = await page.goto('/admin/channels');
  expect(pageResponse?.status()).toBe(200);
  await expect(page).toHaveURL(/\/admin\/login/);

  const response = await page.request.post('/admin/channels?/register', {
    form: {
      channelInput: channelUrl(youtubeChannelId),
      displayName: `Disabled Admin Channel ${suffix}`,
    },
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  expect(await channelCount(youtubeChannelId)).toBe(0);
  expect(await auditCountForYoutube(youtubeChannelId, 'channel.registered')).toBe(0);
});

test('updates channel defaults through the channel update form', async ({ page }) => {
  const suffix = uniqueSuffix();
  const initialBody = await createFixtureTag('body_focus', 'Initial Body', suffix);
  const replacementDiscipline = await createFixtureTag(
    'discipline',
    'Replacement Discipline',
    suffix,
  );
  const youtubeChannelId = uniqueYoutubeChannelId();
  const displayName = `Updated Channel ${suffix}`;

  await openChannels(page);
  const form = registerForm(page);
  await fillUrlRegistration(page, youtubeChannelId, displayName);
  await checkDefault(form, 'Body focus defaults', initialBody.name);
  const registerStatus = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Allowlist channel', exact: true }),
  );
  expect(registerStatus).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: displayName, exact: true })).toBeVisible();
  const channelId = await channelIdFor(youtubeChannelId);

  const updateForm = updateFormFor(page, displayName);
  await expect(updateForm.locator('input[name="channelId"]')).toHaveValue(channelId);
  await defaultGroup(updateForm, 'Body focus defaults')
    .getByRole('checkbox', { name: initialBody.name, exact: true })
    .uncheck();
  await checkDefault(updateForm, 'Discipline defaults', replacementDiscipline.name);
  const updateStatus = await submitAndWait(
    page,
    updateForm.getByRole('button', { name: 'Save defaults', exact: true }),
  );

  expect(updateStatus).toBeLessThan(400);
  const refreshedForm = updateFormFor(page, displayName);
  await expect(
    defaultGroup(refreshedForm, 'Body focus defaults').getByRole('checkbox', {
      name: initialBody.name,
      exact: true,
    }),
  ).not.toBeChecked();
  await expect(
    defaultGroup(refreshedForm, 'Discipline defaults').getByRole('checkbox', {
      name: replacementDiscipline.name,
      exact: true,
    }),
  ).toBeChecked();
  const refreshedItem = channelItem(page, displayName);
  await expect(refreshedItem.getByText(/Last audited: channel\.defaults\.updated/)).toBeVisible();

  const defaults = await queryRows(
    'SELECT tag_id, kind FROM channel_default_tags WHERE channel_id = $1',
    [channelId],
  );
  expect(defaults).toEqual([{ tag_id: replacementDiscipline.id, kind: 'discipline' }]);
  const events = await queryRows(
    "SELECT metadata FROM audit_events WHERE action = 'channel.defaults.updated' AND metadata->>'channelId' = $1",
    [channelId],
  );
  expect(events).toHaveLength(1);
  const metadata = events[0]?.metadata as {
    defaults: Array<{ kind: string; tagId: string; tagName: string }>;
    previousDefaults: Array<{ kind: string; tagId: string; tagName: string }>;
  };
  expect(metadata.defaults).toEqual([
    { kind: 'discipline', tagId: replacementDiscipline.id, tagName: replacementDiscipline.name },
  ]);
  expect(metadata.previousDefaults).toEqual([
    { kind: 'body_focus', tagId: initialBody.id, tagName: initialBody.name },
  ]);
});

test('registers a channel with the keyboard only', async ({ page }) => {
  test.setTimeout(120_000);
  const suffix = uniqueSuffix();
  const bodyTag = await createFixtureTag('body_focus', 'Keyboard Body', suffix);
  const youtubeChannelId = uniqueYoutubeChannelId();
  const displayName = `Keyboard Channel ${suffix}`;

  await openChannels(page);
  const form = registerForm(page);
  const channelUrlInput = form.getByLabel('YouTube channel URL', { exact: true });
  const displayNameInput = form.getByLabel('Display name', { exact: true });
  const bodyCheckbox = defaultGroup(form, 'Body focus defaults').getByRole('checkbox', {
    name: bodyTag.name,
    exact: true,
  });
  const submitButton = form.getByRole('button', { name: 'Allowlist channel', exact: true });

  await tabUntilFocused(page, channelUrlInput);
  await expect(channelUrlInput).toBeFocused();
  await page.keyboard.type(channelUrl(youtubeChannelId));
  await tabUntilFocused(page, displayNameInput);
  await expect(displayNameInput).toBeFocused();
  await page.keyboard.type(displayName);
  await tabUntilFocused(page, bodyCheckbox);
  await expect(bodyCheckbox).toBeFocused();
  await page.keyboard.press(' ');
  await expect(bodyCheckbox).toBeChecked();
  await tabUntilFocused(page, submitButton);
  await expect(submitButton).toBeFocused();
  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/admin/channels',
  );
  await page.keyboard.press('Enter');
  expect((await responsePromise).status()).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: displayName, exact: true })).toBeVisible();
  expect(await channelCount(youtubeChannelId)).toBe(1);
  const metadata = await registrationAuditMetadata(youtubeChannelId);
  expect(metadata.method).toBe('lookup-single');
});

test('channel allowlist page with both registration forms has no axe violations', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openChannels(page);
  const form = registerForm(page);
  await expect(form.getByLabel('YouTube channel URL', { exact: true })).toBeVisible();
  const manualInput = await openManualEntry(page);
  await expect(manualInput).toBeVisible();
  await expect(form.getByLabel('Display name', { exact: true })).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('renders channel names as encoded text instead of markup', async ({ page }) => {
  const suffix = uniqueSuffix();
  const equipmentTag = await createFixtureTag('equipment', 'Encoded Equipment', suffix);
  const youtubeChannelId = uniqueYoutubeChannelId();
  const displayName = `<img src=x onerror="alert('encoded')"> Flow ${suffix}`;
  let dialogSeen = false;
  page.on('dialog', async (dialog) => {
    dialogSeen = true;
    await dialog.dismiss();
  });

  await openChannels(page);
  const form = registerForm(page);
  await fillUrlRegistration(page, youtubeChannelId, displayName);
  await checkDefault(form, 'Equipment defaults', equipmentTag.name);
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Allowlist channel', exact: true }),
  );

  expect(status).toBeLessThan(400);
  const heading = page.getByRole('heading', { name: displayName, exact: true });
  await expect(heading).toBeVisible();
  await expect(heading).toHaveText(displayName);
  const item = channelItem(page, displayName);
  await expect(item).toHaveCount(1);
  await expect(item.locator('img')).toHaveCount(0);
  await expect(item.locator('script')).toHaveCount(0);
  expect(dialogSeen).toBe(false);
});

test('channel allowlist forms remain usable on a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openChannels(page);
  const form = registerForm(page);
  const urlInput = form.getByLabel('YouTube channel URL', { exact: true });
  const displayNameInput = form.getByLabel('Display name', { exact: true });
  const manualInput = await openManualEntry(page);
  await expect(urlInput).toBeVisible();
  await expect(manualInput).toBeVisible();
  await expect(displayNameInput).toBeVisible();
  await expect(defaultGroup(form, 'Body focus defaults')).toBeVisible();
  await expect(form.getByRole('button', { name: 'Allowlist channel', exact: true })).toBeVisible();
  for (const control of [urlInput, manualInput, displayNameInput]) {
    const box = await control.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(375 + 1);
  }
});

test('shows enabled status and disables a channel through its status form with a focused confirmation', async ({
  page,
}) => {
  const channel = await insertChannelFixture();
  await insertRoutineFixture(channel.id, `Disable Routine ${uniqueSuffix()}`, 'published');
  await openChannels(page);

  const item = channelItem(page, channel.displayName);
  await expect(item.getByText('Status: Enabled', { exact: true })).toBeVisible();
  const form = channelStatusFormFor(page, channel);
  await expect(form).toBeVisible();
  const button = form.getByRole('button', { name: 'Disable channel', exact: true });
  await expect(button).toBeVisible();

  const status = await submitAndWait(page, button);
  expect(status).toBeLessThan(400);

  const notice = page.locator('#channels-notice');
  await expect(notice).toHaveAttribute('role', 'status');
  await expect(notice).toHaveAttribute('tabindex', '-1');
  await expect(notice).toHaveText(disableChangedMessage);
  await expect(notice).toBeFocused();

  const refreshedItem = channelItem(page, channel.displayName);
  await expect(refreshedItem.getByText('Status: Disabled', { exact: true })).toBeVisible();
  await expect(
    refreshedItem.getByRole('button', { name: 'Enable channel', exact: true }),
  ).toBeVisible();
  await expect(refreshedItem.getByText(/Last audited: channel\.disabled/)).toBeVisible();
  expect(await channelEnabledState(channel.id)).toBe(false);
  expect(await routineStatusesFor(channel.id)).toEqual([{ status: 'unpublished', version: 2 }]);
});

test('re-enables a disabled channel without republishing its former routines', async ({ page }) => {
  const channel = await insertChannelFixture();
  await insertRoutineFixture(channel.id, `Re-enable Routine ${uniqueSuffix()}`, 'published');
  await openChannels(page);

  const disableButton = channelStatusFormFor(page, channel).getByRole('button', {
    name: 'Disable channel',
    exact: true,
  });
  const disableStatus = await submitAndWait(page, disableButton);
  expect(disableStatus).toBeLessThan(400);
  await expect(page.locator('#channels-notice')).toHaveText(disableChangedMessage);

  const enableButton = channelStatusFormFor(page, channel).getByRole('button', {
    name: 'Enable channel',
    exact: true,
  });
  const enableStatus = await submitAndWait(page, enableButton);
  expect(enableStatus).toBeLessThan(400);

  const notice = page.locator('#channels-notice');
  await expect(notice).toHaveText(enableChangedMessage);
  await expect(notice).toBeFocused();
  const refreshedItem = channelItem(page, channel.displayName);
  await expect(refreshedItem.getByText('Status: Enabled', { exact: true })).toBeVisible();
  await expect(refreshedItem.getByText(/Last audited: channel\.enabled/)).toBeVisible();
  expect(await channelEnabledState(channel.id)).toBe(true);
  expect(await routineStatusesFor(channel.id)).toEqual([{ status: 'unpublished', version: 2 }]);
});

test('repeats a disable submission idempotently without a second audit event', async ({ page }) => {
  const channel = await insertChannelFixture();
  await insertRoutineFixture(channel.id, `Repeat Disable Routine ${uniqueSuffix()}`, 'published');
  await openChannels(page);

  const disableButton = channelStatusFormFor(page, channel).getByRole('button', {
    name: 'Disable channel',
    exact: true,
  });
  const firstStatus = await submitAndWait(page, disableButton);
  expect(firstStatus).toBeLessThan(400);
  await expect(page.locator('#channels-notice')).toHaveText(disableChangedMessage);

  const repeated = await page.request.post('/admin/channels?/setEnabled', {
    form: { channelId: channel.id, enabled: 'false' },
    headers: { accept: 'text/html', origin: appOrigin },
  });

  expect(repeated.status()).toBeLessThan(400);
  expect(await repeated.text()).toContain(disableUnchangedMessage);
  expect(await auditCountForYoutube(channel.youtubeChannelId, 'channel.disabled')).toBe(1);
  expect(await channelEnabledState(channel.id)).toBe(false);
  expect(await routineStatusesFor(channel.id)).toEqual([{ status: 'unpublished', version: 2 }]);
});

test('focuses the error alert for an unknown channel status change', async ({ page }) => {
  const channel = await insertChannelFixture();
  await openChannels(page);

  const status = await submitInjectedChannelStatusForm(page, randomUUID(), 'false');
  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);

  const alert = page.locator('#channels-error');
  await expect(alert).toHaveAttribute('role', 'alert');
  await expect(alert).toHaveAttribute('tabindex', '-1');
  await expect(alert).toHaveText(unknownChannelMessage);
  await expect(alert).toBeFocused();
  expect(await auditCountForYoutube(channel.youtubeChannelId, 'channel.disabled')).toBe(0);
  expect(await channelEnabledState(channel.id)).toBe(true);
});

test('focuses the error alert for invalid channel status input', async ({ page }) => {
  const channel = await insertChannelFixture();
  await insertRoutineFixture(channel.id, `Invalid Status Routine ${uniqueSuffix()}`, 'published');
  await openChannels(page);

  const status = await submitInjectedChannelStatusForm(page, channel.id, 'sideways');
  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);

  const alert = page.locator('#channels-error');
  await expect(alert).toHaveAttribute('role', 'alert');
  await expect(alert).toHaveAttribute('tabindex', '-1');
  await expect(alert).toHaveText(invalidStatusMessage);
  await expect(alert).toBeFocused();
  expect(await channelEnabledState(channel.id)).toBe(true);
  expect(await routineStatusesFor(channel.id)).toEqual([{ status: 'published', version: 1 }]);
});

test('operates the channel status toggle with the keyboard and shows a visible focus indicator', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const channel = await insertChannelFixture();
  await insertRoutineFixture(channel.id, `Keyboard Status Routine ${uniqueSuffix()}`, 'published');
  await openChannels(page);

  const button = channelStatusFormFor(page, channel).getByRole('button', {
    name: 'Disable channel',
    exact: true,
  });
  await expect(button).toBeVisible();
  const saveButton = updateFormFor(page, channel.displayName).getByRole('button', {
    name: 'Save defaults',
    exact: true,
  });
  await saveButton.focus();
  await tabUntilFocused(page, button, 10);
  await expect(button).toBeFocused();

  const box = await button.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
  const focusStyle = await button.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      boxShadow: style.boxShadow,
    };
  });
  expect(focusStyle.outlineStyle !== 'none' || focusStyle.boxShadow !== 'none').toBe(true);

  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/admin/channels',
  );
  await page.keyboard.press('Enter');
  expect((await responsePromise).status()).toBeLessThan(400);
  await expect(page.locator('#channels-notice')).toHaveText(disableChangedMessage);
  await expect(page.locator('#channels-notice')).toBeFocused();
});

test('channel status controls have no axe accessibility violations', async ({ page }) => {
  test.setTimeout(120_000);
  const channel = await insertChannelFixture();
  await insertRoutineFixture(channel.id, `Axe Status Routine ${uniqueSuffix()}`, 'published');
  await openChannels(page);

  const item = channelItem(page, channel.displayName);
  await expect(item.getByText('Status: Enabled', { exact: true })).toBeVisible();
  await expect(
    channelStatusFormFor(page, channel).getByRole('button', {
      name: 'Disable channel',
      exact: true,
    }),
  ).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('keeps channel status controls usable on a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const channel = await insertChannelFixture();
  await insertRoutineFixture(channel.id, `Narrow Status Routine ${uniqueSuffix()}`, 'published');
  await openChannels(page);

  const item = channelItem(page, channel.displayName);
  await expect(item.getByText('Status: Enabled', { exact: true })).toBeVisible();
  const form = channelStatusFormFor(page, channel);
  await expect(form).toBeVisible();
  const button = form.getByRole('button', {
    name: 'Disable channel',
    exact: true,
  });
  await expect(button).toBeVisible();
  const formBox = await form.boundingBox();
  const box = await button.boundingBox();
  expect(formBox?.x ?? -1).toBeGreaterThanOrEqual(0);
  expect((formBox?.x ?? 0) + (formBox?.width ?? 0)).toBeLessThanOrEqual(375 + 1);
  expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(375 + 1);
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
});

test('redirects an unauthenticated status post to login without changing the channel', async ({
  request,
}) => {
  const channel = await insertChannelFixture();
  await insertRoutineFixture(channel.id, `Anonymous Status Routine ${uniqueSuffix()}`, 'published');

  const response = await request.post('/admin/channels?/setEnabled', {
    form: { channelId: channel.id, enabled: 'false' },
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  expect(await channelEnabledState(channel.id)).toBe(true);
  expect(await routineStatusesFor(channel.id)).toEqual([{ status: 'published', version: 1 }]);
  expect(await auditCountForYoutube(channel.youtubeChannelId, 'channel.disabled')).toBe(0);
});

test('redirects a disabled admin status post to login without changing the channel', async ({
  page,
}) => {
  const channel = await insertChannelFixture();
  await insertRoutineFixture(
    channel.id,
    `Disabled Admin Status Routine ${uniqueSuffix()}`,
    'published',
  );
  const email = uniqueEmail('channels-status-disabled');
  await createAdminAccount(TEST_DATABASE_URL, { email, password: e2eAdminPassword });
  await signInAs(page, email, e2eAdminPassword);
  await setAdminDisabled(TEST_DATABASE_URL, email, true);

  const response = await page.request.post('/admin/channels?/setEnabled', {
    form: { channelId: channel.id, enabled: 'false' },
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  expect(await channelEnabledState(channel.id)).toBe(true);
  expect(await routineStatusesFor(channel.id)).toEqual([{ status: 'published', version: 1 }]);
  expect(await auditCountForYoutube(channel.youtubeChannelId, 'channel.disabled')).toBe(0);
});
