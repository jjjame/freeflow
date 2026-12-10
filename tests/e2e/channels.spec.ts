import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import {
  expect,
  test,
  type APIRequestContext,
  type APIResponse,
  type Locator,
  type Page,
} from '@playwright/test';
import pg from 'pg';
import { createAdminAccount, setAdminDisabled } from '../../src/lib/server/admin';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

test.describe.configure({ mode: 'serial' });

const seededAdmin = { email: 'admin@freeflow.test', password: 'freeflow-test-admin-password' };
const e2eAdminPassword = 'freeflow-channels-e2e-password';
const appOrigin = 'http://127.0.0.1:4173';
const unknownChannelMessage = 'The channel could not be found.';
const disableChangedMessage = 'Channel disabled. Its published routines were unpublished.';
const disableUnchangedMessage = 'Channel is already disabled.';
const enableChangedMessage = 'Channel enabled. Existing routines stay unpublished until review.';
const invalidStatusMessage = 'The channel status could not be changed.';
const fixtureResolvedHandle = 'e2e-resolved';
const fixtureResolvedChannelId = 'UCe2eResolvedChannel0001';
const fixtureCustomChannelId = 'UCe2eCustomChannel000001';
const fixtureUsernameChannelId = 'UCe2eUsernameChannel0001';
const fixtureMultiFirstChannelId = 'UCe2eMultiFirstChannel01';
const fixtureMultiSecondChannelId = 'UCe2eMultiSecondChannel1';
const fixtureMultiFirstDisplayName = '<img src=x onerror="alert(\'candidate\')"> First Candidate';
const fixtureMultiSecondDisplayName = 'Second Candidate';
const unknownCandidateChannelId = 'UCe2eMultiUnknownChannel';
const fixtureEncodedChannelId = 'UCe2eEncodedChannel00001';
const lookupFixtureChannelIds = [
  fixtureResolvedChannelId,
  fixtureCustomChannelId,
  fixtureUsernameChannelId,
  fixtureMultiFirstChannelId,
  fixtureMultiSecondChannelId,
  fixtureEncodedChannelId,
];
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

async function channelCount(youtubeChannelId: string): Promise<number> {
  const rows = await queryRows(
    'SELECT count(*)::int AS count FROM channels WHERE youtube_channel_id = $1',
    [youtubeChannelId],
  );
  return Number(rows[0]?.count);
}

async function channelCountForDisplayName(displayName: string): Promise<number> {
  const rows = await queryRows(
    'SELECT count(*)::int AS count FROM channels WHERE display_name = $1',
    [displayName],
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

async function channelHandleFor(youtubeChannelId: string): Promise<string | null> {
  const rows = await queryRows(
    'SELECT youtube_handle FROM channels WHERE youtube_channel_id = $1',
    [youtubeChannelId],
  );
  return rows[0]?.youtube_handle === null ? null : String(rows[0]?.youtube_handle);
}

async function auditCountForYoutube(youtubeChannelId: string, action: string): Promise<number> {
  const rows = await queryRows(
    "SELECT count(*)::int AS count FROM audit_events WHERE action = $1 AND metadata->>'youtubeChannelId' = $2",
    [action, youtubeChannelId],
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

interface E2eChannelFixture {
  id: string;
  youtubeChannelId: string;
  youtubeHandle: string | null;
  displayName: string;
  updatedAt: string;
}

async function insertChannelFixture(handle?: string): Promise<E2eChannelFixture> {
  const youtubeChannelId = uniqueYoutubeChannelId();
  const displayName = `Status Channel ${uniqueSuffix()}`;
  const youtubeHandle = handle ?? `status-${uniqueSuffix().replaceAll('-', '').slice(0, 12)}`;
  const rows = await queryRows(
    `INSERT INTO channels (youtube_channel_id, youtube_handle, display_name)
     VALUES ($1, $2, $3)
     RETURNING id, updated_at`,
    [youtubeChannelId, youtubeHandle, displayName],
  );
  const id = String(rows[0]?.id);
  createdE2eChannelIds.add(id);
  return {
    id,
    youtubeChannelId,
    youtubeHandle,
    displayName,
    updatedAt: new Date(rows[0]?.updated_at as string | Date).toISOString(),
  };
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
  updatedAt: string,
): Promise<number> {
  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/admin/channels',
  );
  await page.evaluate(
    ({ channelId: targetChannelId, enabled: targetEnabled, updatedAt: targetUpdatedAt }) => {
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
      const updatedInput = document.createElement('input');
      updatedInput.type = 'hidden';
      updatedInput.name = 'updatedAt';
      updatedInput.value = targetUpdatedAt;
      form.append(channelInput, enabledInput, updatedInput);
      document.body.append(form);
      form.submit();
    },
    { channelId, enabled, updatedAt },
  );
  const response = await responsePromise;
  await page.waitForLoadState('domcontentloaded');
  return response.status();
}

async function channelEnabledState(channelId: string): Promise<boolean | undefined> {
  const rows = await queryRows('SELECT enabled FROM channels WHERE id = $1', [channelId]);
  return rows[0]?.enabled as boolean | undefined;
}

async function channelUpdatedAt(channelId: string): Promise<string> {
  const rows = await queryRows('SELECT updated_at FROM channels WHERE id = $1', [channelId]);
  const value = rows[0]?.updated_at;
  if (!value) {
    throw new Error('The channel updated_at token is required');
  }
  return new Date(value as string | Date).toISOString();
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
  const registered = await queryRows(
    'SELECT id FROM channels WHERE youtube_channel_id = ANY($1::text[])',
    [lookupFixtureChannelIds],
  );
  const channelIds = new Set([...createdE2eChannelIds, ...registered.map((row) => String(row.id))]);
  createdE2eChannelIds.clear();
  if (channelIds.size === 0) {
    return;
  }
  const ids = [...channelIds];
  await queryRows(
    `DELETE FROM routine_tags
      WHERE routine_id IN (SELECT id FROM routines WHERE channel_id = ANY($1::uuid[]))`,
    [ids],
  );
  await queryRows('DELETE FROM routines WHERE channel_id = ANY($1::uuid[])', [ids]);
  await queryRows('DELETE FROM channel_default_tags WHERE channel_id = ANY($1::uuid[])', [ids]);
  await queryRows(
    `DELETE FROM audit_events
      WHERE metadata->>'channelId' = ANY($1::text[])
         OR metadata->>'youtubeChannelId' = ANY($2::text[])`,
    [ids, lookupFixtureChannelIds],
  );
  await queryRows('DELETE FROM channels WHERE id = ANY($1::uuid[])', [ids]);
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

function resolveForm(page: Page): Locator {
  return page.getByRole('form', { name: 'Resolve channel', exact: true });
}

function resolvedForm(page: Page): Locator {
  return page.getByRole('form', { name: 'Register channel', exact: true });
}

function candidateForm(page: Page): Locator {
  return page.getByRole('form', { name: 'Choose channel', exact: true });
}

function manualForm(page: Page): Locator {
  return page.getByRole('form', { name: 'Register with a channel ID', exact: true });
}

function resolveInput(page: Page): Locator {
  return resolveForm(page).getByLabel('YouTube channel URL or handle', { exact: true });
}

function resolvedCanonicalInput(page: Page): Locator {
  return resolvedForm(page).getByLabel('YouTube channel ID', { exact: true });
}

function channelItem(page: Page, displayName: string): Locator {
  return page
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: displayName, exact: true }) });
}

function updateFormFor(page: Page, displayName: string): Locator {
  return channelItem(page, displayName)
    .getByRole('form')
    .filter({ has: page.getByRole('button', { name: 'Save changes', exact: true }) });
}

function enabledCheckbox(form: Locator): Locator {
  return form.getByRole('checkbox', { name: 'Enabled', exact: true });
}

async function expectNoDefaultControls(form: Locator): Promise<void> {
  await expect(
    form.locator(
      'input[name="body_focus"], input[name="discipline"], input[name="experience_level"], input[name="equipment"]',
    ),
  ).toHaveCount(0);
  await expect(form.getByRole('group', { name: /defaults/i })).toHaveCount(0);
  await expect(form.getByRole('button', { name: 'Save defaults', exact: true })).toHaveCount(0);
  await expect(form.getByText(/Body focus defaults|Discipline defaults/i)).toHaveCount(0);
}

async function expectReadOnlyIdentity(
  form: Locator,
  youtubeChannelId: string,
  handle: string | null,
): Promise<void> {
  const canonicalInput = form.locator(`input[value="${youtubeChannelId}"]`);
  if ((await canonicalInput.count()) > 0) {
    await expect(canonicalInput.first()).toHaveJSProperty('readOnly', true);
  } else {
    await expect(form.getByText(new RegExp(youtubeChannelId))).toBeVisible();
  }
  if (handle) {
    const handleInput = form.locator(`input[value="${handle}"], input[value="@${handle}"]`);
    if ((await handleInput.count()) > 0) {
      for (const input of await handleInput.all()) {
        await expect(input).toHaveJSProperty('readOnly', true);
      }
    } else {
      await expect(form.getByText(new RegExp(`@?${handle}`))).toBeVisible();
    }
  }
  const editableValues = await form
    .locator('input:not([type="hidden"])')
    .evaluateAll((inputs) =>
      inputs
        .filter((input) => !(input as HTMLInputElement).readOnly)
        .map((input) => (input as HTMLInputElement).value),
    );
  expect(editableValues).not.toContain(youtubeChannelId);
  if (handle) {
    expect(editableValues).not.toContain(handle);
    expect(editableValues).not.toContain(`@${handle}`);
  }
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

async function resolveChannel(page: Page, value: string): Promise<number> {
  const form = resolveForm(page);
  await form.getByLabel('YouTube channel URL or handle', { exact: true }).fill(value);
  return submitAndWait(page, form.getByRole('button', { name: 'Resolve channel', exact: true }));
}

async function openManualEntry(page: Page): Promise<Locator> {
  const input = manualForm(page).getByLabel('YouTube channel ID', { exact: true });
  if (!(await input.isVisible())) {
    await page.getByText('Register with a channel ID', { exact: true }).click();
  }
  await expect(input).toBeVisible();
  return input;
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

async function postResolve(
  page: Page,
  form: Record<string, string>,
  origin = appOrigin,
): Promise<APIResponse> {
  return page.request.post('/admin/channels?/resolve', {
    form,
    headers: { accept: 'text/html', origin },
    maxRedirects: 0,
  });
}

async function postEdit(
  page: Page,
  form: Record<string, string>,
  origin = appOrigin,
): Promise<APIResponse> {
  return page.request.post('/admin/channels?/update', {
    form,
    headers: { accept: 'text/html', origin },
    maxRedirects: 0,
  });
}

async function postStatus(
  page: Page,
  form: Record<string, string>,
  origin = appOrigin,
): Promise<APIResponse> {
  return page.request.post('/admin/channels?/setEnabled', {
    form,
    headers: { accept: 'text/html', origin },
    maxRedirects: 0,
  });
}

async function formUpdatedAt(form: Locator): Promise<string> {
  const value = await form.locator('input[name="updatedAt"]').inputValue();
  expect(value).not.toBe('');
  return value;
}

function candidateSubmit(page: Page): Locator {
  return candidateForm(page).getByRole('button');
}

function multiCandidateEntries(selectedId?: string): Array<[string, string]> {
  const entries: Array<[string, string]> = [
    ['candidateChannelId', fixtureMultiFirstChannelId],
    ['candidateDisplayName', fixtureMultiFirstDisplayName],
    ['candidateChannelId', fixtureMultiSecondChannelId],
    ['candidateDisplayName', fixtureMultiSecondDisplayName],
  ];
  if (selectedId !== undefined) {
    entries.push(['candidateId', selectedId]);
  }
  return entries;
}

async function postChoose(
  request: APIRequestContext,
  entries: Array<[string, string]>,
  origin = appOrigin,
): Promise<APIResponse> {
  const body = new URLSearchParams();
  for (const [name, value] of entries) {
    body.append(name, value);
  }
  return request.post('/admin/channels?/choose', {
    data: body.toString(),
    headers: {
      accept: 'text/html',
      'content-type': 'application/x-www-form-urlencoded',
      origin,
    },
    maxRedirects: 0,
  });
}

async function expectChooseValidation(page: Page, response: APIResponse): Promise<void> {
  expect(response.status()).toBe(400);
  const body = await response.text();
  const alert = await page.evaluate((html) => {
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    const element = parsed.getElementById('channels-error');
    if (!element) {
      return null;
    }
    return {
      role: element.getAttribute('role'),
      tabIndex: element.getAttribute('tabindex'),
      text: element.textContent ?? '',
    };
  }, body);
  expect(alert).toMatchObject({ role: 'alert', tabIndex: '-1' });
  expect(alert?.text.trim() ?? '').not.toBe('');
}

async function chooseCandidate(page: Page, channelId: string): Promise<number> {
  await expect(candidateSubmit(page)).toBeVisible();
  await candidateForm(page).locator(`input[name="candidateId"][value="${channelId}"]`).check();
  return submitAndWait(page, candidateSubmit(page));
}

async function expectNoMultiRegistration(): Promise<void> {
  expect(await channelCount(fixtureMultiFirstChannelId)).toBe(0);
  expect(await channelCount(fixtureMultiSecondChannelId)).toBe(0);
  expect(await auditCountForYoutube(fixtureMultiFirstChannelId, 'channel.registered')).toBe(0);
  expect(await auditCountForYoutube(fixtureMultiSecondChannelId, 'channel.registered')).toBe(0);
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

test('renders the resolve form with a handle input and the manual disclosure', async ({ page }) => {
  await openChannels(page);
  const form = resolveForm(page);
  const input = form.getByLabel('YouTube channel URL or handle', { exact: true });

  await expect(input).toBeVisible();
  await expect(input).toHaveAttribute('name', 'channelInput');
  await expect(form.getByRole('button', { name: 'Resolve channel', exact: true })).toBeVisible();
  await expect(page.getByText('Register with a channel ID', { exact: true })).toBeVisible();
  const manualInput = await openManualEntry(page);
  await expect(manualInput).toHaveAttribute('name', 'manualChannelId');
  await expect(manualForm(page).getByLabel('Display name', { exact: true })).toBeVisible();
  await expect(
    manualForm(page).getByRole('button', { name: 'Register channel', exact: true }),
  ).toBeVisible();
  await expect(enabledCheckbox(manualForm(page))).toBeChecked();
  await expectNoDefaultControls(manualForm(page));
});

test('registers a channel-id URL without showing a lookup candidate', async ({ page }) => {
  const youtubeChannelId = uniqueYoutubeChannelId();
  const displayName = `Channel Id Url ${uniqueSuffix()}`;

  await openChannels(page);
  const resolveStatus = await resolveChannel(page, channelUrl(youtubeChannelId));
  expect(resolveStatus).toBeLessThan(400);

  const form = resolvedForm(page);
  await expect(form).toBeVisible();
  const canonicalInput = resolvedCanonicalInput(page);
  await expect(canonicalInput).toHaveValue(youtubeChannelId);
  await expect(canonicalInput).toHaveJSProperty('readOnly', true);
  await expect(form.getByText(new RegExp(youtubeChannelId))).toBeVisible();
  await expect(enabledCheckbox(form)).toBeChecked();
  await expectNoDefaultControls(form);
  await form.getByLabel('Display name', { exact: true }).fill(displayName);
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Register channel', exact: true }),
  );

  expect(status).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: displayName, exact: true })).toBeVisible();
  expect(await channelCount(youtubeChannelId)).toBe(1);
  expect(await channelHandleFor(youtubeChannelId)).toBeNull();
  const metadata = await registrationAuditMetadata(youtubeChannelId);
  expect(metadata).toMatchObject({ enabled: true });
  expect(metadata).not.toHaveProperty('defaults');
});

test('shows only display name, read-only identity, status and register on a resolved form', async ({
  page,
}) => {
  await openChannels(page);
  await resolveChannel(page, `@${fixtureResolvedHandle}`);

  const form = resolvedForm(page);
  await expect(form).toBeVisible();
  await expect(form.getByLabel('Display name', { exact: true })).toBeVisible();
  await expect(form.getByLabel('Display name', { exact: true })).toHaveAttribute('required', '');
  await expect(resolvedCanonicalInput(page)).toHaveJSProperty('readOnly', true);
  await expect(form.getByText(new RegExp(`@${fixtureResolvedHandle}`))).toBeVisible();
  await expect(enabledCheckbox(form)).toBeVisible();
  await expect(enabledCheckbox(form)).toBeChecked();
  await expect(form.getByRole('button', { name: 'Register channel', exact: true })).toBeVisible();
  await expectReadOnlyIdentity(form, fixtureResolvedChannelId, fixtureResolvedHandle);
  await expectNoDefaultControls(form);
});

test('resolves a handle through the fixture API, auto-fills an editable name and registers it', async ({
  page,
}) => {
  const displayName = `Edited Resolved Channel ${uniqueSuffix()}`;

  await openChannels(page);
  const resolveStatus = await resolveChannel(page, `@${fixtureResolvedHandle}`);
  expect(resolveStatus).toBeLessThan(400);

  const form = resolvedForm(page);
  await expect(form).toBeVisible();
  await expect(resolvedCanonicalInput(page)).toHaveValue(fixtureResolvedChannelId);
  await expect(resolvedCanonicalInput(page)).toHaveJSProperty('readOnly', true);
  await expect(form.getByText(new RegExp(`@${fixtureResolvedHandle}`))).toBeVisible();
  const displayNameInput = form.getByLabel('Display name', { exact: true });
  await expect(displayNameInput).toHaveValue('Resolved Fixture Channel');
  await displayNameInput.fill(displayName);
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Register channel', exact: true }),
  );

  expect(status).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: displayName, exact: true })).toBeVisible();
  expect(await channelCount(fixtureResolvedChannelId)).toBe(1);
  expect(await channelHandleFor(fixtureResolvedChannelId)).toBe(fixtureResolvedHandle);
  const metadata = await registrationAuditMetadata(fixtureResolvedChannelId);
  expect(metadata).toMatchObject({
    youtubeChannelId: fixtureResolvedChannelId,
    youtubeHandle: fixtureResolvedHandle,
    method: 'lookup-single',
    lookupOutcome: 'resolved',
    enabled: true,
  });
  expect(metadata).not.toHaveProperty('defaults');
});

test('resolves a custom channel URL through both official probes', async ({ page }) => {
  const displayName = `Custom Fixture Channel ${uniqueSuffix()}`;

  await openChannels(page);
  const resolveStatus = await resolveChannel(page, 'https://youtube.com/c/e2e-custom');
  expect(resolveStatus).toBeLessThan(400);

  const form = resolvedForm(page);
  await expect(resolvedCanonicalInput(page)).toHaveValue(fixtureCustomChannelId);
  await expect(form.getByLabel('Display name', { exact: true })).toHaveValue(
    'Custom Fixture Channel',
  );
  await form.getByLabel('Display name', { exact: true }).fill(displayName);
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Register channel', exact: true }),
  );

  expect(status).toBeLessThan(400);
  expect(await channelCount(fixtureCustomChannelId)).toBe(1);
  expect(
    await queryRows('SELECT display_name FROM channels WHERE youtube_channel_id = $1', [
      fixtureCustomChannelId,
    ]),
  ).toEqual([{ display_name: displayName }]);
});

test('resolves a user channel URL through forUsername', async ({ page }) => {
  const displayName = `Username Fixture Channel ${uniqueSuffix()}`;

  await openChannels(page);
  const resolveStatus = await resolveChannel(page, 'https://youtube.com/user/e2e-username');
  expect(resolveStatus).toBeLessThan(400);

  const form = resolvedForm(page);
  await expect(resolvedCanonicalInput(page)).toHaveValue(fixtureUsernameChannelId);
  await expect(form.getByLabel('Display name', { exact: true })).toHaveValue(
    'Username Fixture Channel',
  );
  await form.getByLabel('Display name', { exact: true }).fill(displayName);
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Register channel', exact: true }),
  );

  expect(status).toBeLessThan(400);
  expect(await channelCount(fixtureUsernameChannelId)).toBe(1);
});

test('rejects a duplicate resolved channel id, names the existing channel and creates nothing', async ({
  page,
}) => {
  const existingDisplayName = `Duplicate Existing ${uniqueSuffix()}`;
  const secondDisplayName = `Duplicate Second ${uniqueSuffix()}`;

  await openChannels(page);
  await resolveChannel(page, `@${fixtureResolvedHandle}`);
  const firstForm = resolvedForm(page);
  await firstForm.getByLabel('Display name', { exact: true }).fill(existingDisplayName);
  const firstStatus = await submitAndWait(
    page,
    firstForm.getByRole('button', { name: 'Register channel', exact: true }),
  );
  expect(firstStatus).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: existingDisplayName, exact: true })).toBeVisible();

  await resolveChannel(page, `@${fixtureResolvedHandle}`);
  const secondForm = resolvedForm(page);
  await secondForm.getByLabel('Display name', { exact: true }).fill(secondDisplayName);
  const duplicateStatus = await submitAndWait(
    page,
    secondForm.getByRole('button', { name: 'Register channel', exact: true }),
  );

  expect(duplicateStatus).toBeGreaterThanOrEqual(400);
  expect(duplicateStatus).toBeLessThan(500);
  const alert = await expectValidationAlert(page);
  await expect(alert).toContainText(existingDisplayName);
  expect(await channelCount(fixtureResolvedChannelId)).toBe(1);
  expect(await auditCountForYoutube(fixtureResolvedChannelId, 'channel.registered')).toBe(1);
  expect(await channelCountForDisplayName(secondDisplayName)).toBe(0);
});

for (const [lookupLabel, value] of [
  ['no match', '@e2e-none'],
  ['failed', '@e2e-failed'],
  ['malformed', '@e2e-malformed'],
] as const) {
  test(`retains the input after a ${lookupLabel} lookup and allows manual registration`, async ({
    page,
  }) => {
    const displayName = `Manual After ${uniqueSuffix()}`;
    const manualChannelId = uniqueYoutubeChannelId();

    await openChannels(page);
    const status = await resolveChannel(page, value);

    expect(status).toBeGreaterThanOrEqual(400);
    expect(status).toBeLessThan(500);
    await expectValidationAlert(page);
    await expect(resolveInput(page)).toHaveValue(value);
    await expect(page.getByText('Register with a channel ID', { exact: true })).toBeVisible();

    const manualInput = await openManualEntry(page);
    await manualInput.fill(manualChannelId);
    await manualForm(page).getByLabel('Display name', { exact: true }).fill(displayName);
    const manualStatus = await submitAndWait(
      page,
      manualForm(page).getByRole('button', { name: 'Register channel', exact: true }),
    );

    expect(manualStatus).toBeLessThan(400);
    await expect(page.getByRole('heading', { name: displayName, exact: true })).toBeVisible();
    expect(await channelCount(manualChannelId)).toBe(1);
    const metadata = await registrationAuditMetadata(manualChannelId);
    expect(metadata.method).toBe('manual');
    expect(await routineCountForChannel(await channelIdFor(manualChannelId))).toBe(0);
    expect(await importIssueCountForSource(manualChannelId)).toBe(0);
  });
}

test('lists every distinct candidate for a multi-match lookup without auto-selecting or registering', async ({
  page,
}) => {
  await openChannels(page);
  const status = await resolveChannel(page, '@e2e-multi');

  expect(status).toBeLessThan(400);
  const form = candidateForm(page);
  await expect(form).toBeVisible();
  await expect(resolvedForm(page)).toHaveCount(0);
  await expect(resolveInput(page)).toHaveValue('@e2e-multi');
  const radios = form.getByRole('radio');
  await expect(radios).toHaveCount(2);
  for (const radio of await radios.all()) {
    await expect(radio).not.toBeChecked();
  }
  await expect(form.getByText(/First Candidate/)).toBeVisible();
  await expect(form.getByText(/Second Candidate/)).toBeVisible();
  await expect(
    form.getByText(`YouTube channel ID: ${fixtureMultiFirstChannelId}`, { exact: true }),
  ).toBeVisible();
  await expect(
    form.getByText(`YouTube channel ID: ${fixtureMultiSecondChannelId}`, { exact: true }),
  ).toBeVisible();
  await expect(page.getByText('Register with a channel ID', { exact: true })).toBeVisible();
  expect(await channelCount(fixtureMultiFirstChannelId)).toBe(0);
  expect(await channelCount(fixtureMultiSecondChannelId)).toBe(0);
  expect(await auditCountForYoutube(fixtureMultiFirstChannelId, 'channel.registered')).toBe(0);
  expect(await auditCountForYoutube(fixtureMultiSecondChannelId, 'channel.registered')).toBe(0);
});

test('shows every candidate with hidden pairs, an explicit submit and no preselection', async ({
  page,
}) => {
  await openChannels(page);
  const status = await resolveChannel(page, '@e2e-multi');

  expect(status).toBeLessThan(400);
  const form = candidateForm(page);
  await expect(form).toBeVisible();
  await expect(form).toHaveAttribute('method', 'post');
  await expect(form).toHaveAttribute('action', '?/choose');
  await expect(resolvedForm(page)).toHaveCount(0);
  const radios = form.getByRole('radio');
  await expect(radios).toHaveCount(2);
  for (const radio of await radios.all()) {
    await expect(radio).not.toBeChecked();
  }
  await expect(form.getByText(fixtureMultiFirstDisplayName, { exact: true })).toBeVisible();
  await expect(form.getByText(fixtureMultiSecondDisplayName, { exact: true })).toBeVisible();
  await expect(
    form.getByText(`YouTube channel ID: ${fixtureMultiFirstChannelId}`, { exact: true }),
  ).toBeVisible();
  await expect(
    form.getByText(`YouTube channel ID: ${fixtureMultiSecondChannelId}`, { exact: true }),
  ).toBeVisible();
  await expect(candidateSubmit(page)).toBeVisible();

  const hiddenChannelIds = form.locator('input[type="hidden"][name="candidateChannelId"]');
  const hiddenDisplayNames = form.locator('input[type="hidden"][name="candidateDisplayName"]');
  await expect(hiddenChannelIds).toHaveCount(2);
  await expect(hiddenDisplayNames).toHaveCount(2);
  expect(
    await hiddenChannelIds.evaluateAll((inputs) =>
      inputs.map((input) => (input as HTMLInputElement).value),
    ),
  ).toEqual([fixtureMultiFirstChannelId, fixtureMultiSecondChannelId]);
  expect(
    await hiddenDisplayNames.evaluateAll((inputs) =>
      inputs.map((input) => (input as HTMLInputElement).value),
    ),
  ).toEqual([fixtureMultiFirstDisplayName, fixtureMultiSecondDisplayName]);
  await expectNoMultiRegistration();
});

test('rejects a candidate form submission with no selection and registers nothing', async ({
  page,
}) => {
  await openChannels(page);
  const resolveStatus = await resolveChannel(page, '@e2e-multi');

  expect(resolveStatus).toBeLessThan(400);
  await expect(candidateForm(page)).toBeVisible();
  await expect(candidateSubmit(page)).toBeVisible();
  const status = await submitAndWait(page, candidateSubmit(page));

  expect(status).toBe(400);
  await expectValidationAlert(page);
  await expectNoMultiRegistration();
});

const invalidChoosePayloads: Array<{ label: string; entries: Array<[string, string]> }> = [
  { label: 'an empty selection', entries: multiCandidateEntries('') },
  {
    label: 'a selection outside the submitted candidates',
    entries: multiCandidateEntries(unknownCandidateChannelId),
  },
  {
    label: 'mismatched candidate counts',
    entries: [
      ['candidateChannelId', fixtureMultiFirstChannelId],
      ['candidateChannelId', fixtureMultiSecondChannelId],
      ['candidateDisplayName', fixtureMultiFirstDisplayName],
      ['candidateId', fixtureMultiSecondChannelId],
    ],
  },
  {
    label: 'an invalid candidate channel id',
    entries: [
      ['candidateChannelId', 'UCshort'],
      ['candidateDisplayName', fixtureMultiFirstDisplayName],
      ['candidateId', 'UCshort'],
    ],
  },
];

for (const { label, entries } of invalidChoosePayloads) {
  test(`rejects a choose post with ${label} and registers nothing`, async ({ page }) => {
    await openChannels(page);
    const response = await postChoose(page.request, entries);

    await expectChooseValidation(page, response);
    await expectNoMultiRegistration();
  });
}

test('shows the chosen candidate identity with an editable name and lookup-selected method', async ({
  page,
}) => {
  await openChannels(page);
  await resolveChannel(page, '@e2e-multi');
  const status = await chooseCandidate(page, fixtureMultiSecondChannelId);

  expect(status).toBeLessThan(400);
  const form = resolvedForm(page);
  await expect(form).toBeVisible();
  await expect(candidateForm(page)).toHaveCount(0);
  const canonicalInput = resolvedCanonicalInput(page);
  await expect(canonicalInput).toHaveValue(fixtureMultiSecondChannelId);
  await expect(canonicalInput).toHaveJSProperty('readOnly', true);
  await expect(
    form.getByText(`YouTube channel ID: ${fixtureMultiSecondChannelId}`, { exact: true }),
  ).toBeVisible();
  await expect(
    form.getByText(`YouTube channel ID: ${fixtureMultiFirstChannelId}`, { exact: true }),
  ).toHaveCount(0);
  const displayNameInput = form.getByLabel('Display name', { exact: true });
  await expect(displayNameInput).toHaveValue(fixtureMultiSecondDisplayName);
  await expect(displayNameInput).toHaveJSProperty('readOnly', false);
  await expect(form.locator('input[name="method"]')).toHaveValue('lookup-selected');
  await expectNoMultiRegistration();
});

test('registers the chosen candidate with lookup-selected and rejects a second as a duplicate', async ({
  page,
}) => {
  const displayName = `Chosen Candidate ${uniqueSuffix()}`;

  await openChannels(page);
  await resolveChannel(page, '@e2e-multi');
  const chooseStatus = await chooseCandidate(page, fixtureMultiSecondChannelId);
  expect(chooseStatus).toBeLessThan(400);

  const form = resolvedForm(page);
  await expect(form).toBeVisible();
  await form.getByLabel('Display name', { exact: true }).fill(displayName);
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Register channel', exact: true }),
  );

  expect(status).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: displayName, exact: true })).toBeVisible();
  expect(await channelCount(fixtureMultiSecondChannelId)).toBe(1);
  expect(await channelCount(fixtureMultiFirstChannelId)).toBe(0);
  expect(await auditCountForYoutube(fixtureMultiSecondChannelId, 'channel.registered')).toBe(1);
  const metadata = await registrationAuditMetadata(fixtureMultiSecondChannelId);
  expect(metadata).toMatchObject({
    youtubeChannelId: fixtureMultiSecondChannelId,
    method: 'lookup-selected',
    lookupOutcome: 'resolved',
  });

  await resolveChannel(page, '@e2e-multi');
  const duplicateChooseStatus = await chooseCandidate(page, fixtureMultiSecondChannelId);
  expect(duplicateChooseStatus).toBeLessThan(400);
  const duplicateForm = resolvedForm(page);
  await expect(duplicateForm).toBeVisible();
  await duplicateForm
    .getByLabel('Display name', { exact: true })
    .fill(`Duplicate ${uniqueSuffix()}`);
  const duplicateStatus = await submitAndWait(
    page,
    duplicateForm.getByRole('button', { name: 'Register channel', exact: true }),
  );

  expect(duplicateStatus).toBeGreaterThanOrEqual(400);
  expect(duplicateStatus).toBeLessThan(500);
  const alert = await expectValidationAlert(page);
  await expect(alert).toContainText(displayName);
  expect(await channelCount(fixtureMultiSecondChannelId)).toBe(1);
  expect(await channelCount(fixtureMultiFirstChannelId)).toBe(0);
  expect(await auditCountForYoutube(fixtureMultiSecondChannelId, 'channel.registered')).toBe(1);
});

test('rejects a malformed channel id URL, focuses the alert and preserves the input', async ({
  page,
}) => {
  const submittedUrl = 'https://youtube.com/channel/UCshort';

  await openChannels(page);
  const status = await resolveChannel(page, submittedUrl);

  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
  await expectValidationAlert(page);
  await expect(resolveInput(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(resolveInput(page)).toHaveAttribute('aria-describedby', /channels-error/);
  await expect(resolveInput(page)).toHaveValue(submittedUrl);
  expect(await channelCount('UCshort')).toBe(0);
});

test('rejects invalid channel path segments without lookup or registration', async ({ page }) => {
  const submittedValues = ['https://youtube.com/@', 'https://youtube.com/c/Yoga%20With%20Adriene'];

  await openChannels(page);

  for (const submittedValue of submittedValues) {
    const status = await resolveChannel(page, submittedValue);

    expect(status).toBeGreaterThanOrEqual(400);
    expect(status).toBeLessThan(500);
    const alert = await expectValidationAlert(page);
    await expect(alert).toHaveText(/malformed|supported YouTube channel URL/i);
    await expect(alert).not.toContainText('No YouTube channel matched.');
    await expect(resolveInput(page)).toHaveValue(submittedValue);
    await expect(page.getByText('Register with a channel ID', { exact: true })).toBeVisible();
    await expect(resolvedForm(page)).toHaveCount(0);
    await expect(candidateForm(page)).toHaveCount(0);
  }

  const registered = await queryRows(
    'SELECT id FROM channels WHERE display_name = ANY($1::text[]) OR youtube_handle = ANY($1::text[])',
    [['@', 'Yoga With Adriene', 'Yoga%20With%20Adriene']],
  );
  expect(registered).toEqual([]);
});

test('rejects an unsupported channel URL, focuses the alert and preserves the input', async ({
  page,
}) => {
  const submittedUrl = 'https://vimeo.com/channel/UCabcdefghijklmnopqrstuv';

  await openChannels(page);
  const status = await resolveChannel(page, submittedUrl);

  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
  await expectValidationAlert(page);
  await expect(resolveInput(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(resolveInput(page)).toHaveValue(submittedUrl);
});

test('directs a bare channel id in the resolve field to manual entry', async ({ page }) => {
  const youtubeChannelId = 'UCabcdefghijklmnopqrstuv';

  await openChannels(page);
  const status = await resolveChannel(page, youtubeChannelId);

  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
  const alert = await expectValidationAlert(page);
  await expect(alert).toHaveText(/channel id/i);
  await expect(resolveInput(page)).toHaveValue(youtubeChannelId);
  await expect(page.getByText('Register with a channel ID', { exact: true })).toBeVisible();
  expect(await channelCount(youtubeChannelId)).toBe(0);
});

test('rejects empty and whitespace-only resolve input and preserves the value', async ({
  page,
}) => {
  await openChannels(page);
  const emptyStatus = await resolveChannel(page, '');

  expect(emptyStatus).toBeGreaterThanOrEqual(400);
  expect(emptyStatus).toBeLessThan(500);
  await expectValidationAlert(page);
  await expect(resolveInput(page)).toHaveValue('');

  const whitespaceStatus = await resolveChannel(page, '   ');

  expect(whitespaceStatus).toBeGreaterThanOrEqual(400);
  expect(whitespaceStatus).toBeLessThan(500);
  await expectValidationAlert(page);
  await expect(resolveInput(page)).toHaveValue('   ');
});

test('rejects a whitespace-only display name in the resolved form and preserves the identity', async ({
  page,
}) => {
  const submittedDisplayName = '   ';

  await openChannels(page);
  await resolveChannel(page, `@${fixtureResolvedHandle}`);
  const form = resolvedForm(page);
  await form.getByLabel('Display name', { exact: true }).fill(submittedDisplayName);
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Register channel', exact: true }),
  );

  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
  await expectValidationAlert(page);
  await expect(resolvedCanonicalInput(page)).toHaveValue(fixtureResolvedChannelId);
  await expect(resolvedForm(page).getByLabel('Display name', { exact: true })).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await expect(resolvedForm(page).getByLabel('Display name', { exact: true })).toHaveValue(
    submittedDisplayName,
  );
  expect(await channelCount(fixtureResolvedChannelId)).toBe(0);
});

test('registers a resolved channel as disabled when the status control is cleared', async ({
  page,
}) => {
  const youtubeChannelId = uniqueYoutubeChannelId();
  const displayName = `Disabled Registration ${uniqueSuffix()}`;

  await openChannels(page);
  await resolveChannel(page, channelUrl(youtubeChannelId));
  const form = resolvedForm(page);
  await form.getByLabel('Display name', { exact: true }).fill(displayName);
  await enabledCheckbox(form).uncheck();
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Register channel', exact: true }),
  );

  expect(status).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: displayName, exact: true })).toBeVisible();
  expect(
    await queryRows('SELECT enabled FROM channels WHERE youtube_channel_id = $1', [
      youtubeChannelId,
    ]),
  ).toEqual([{ enabled: false }]);
  const metadata = await registrationAuditMetadata(youtubeChannelId);
  expect(metadata).toMatchObject({ enabled: false });
  expect(metadata).not.toHaveProperty('defaults');
  expect(
    await queryRows(
      'SELECT tag_id FROM channel_default_tags WHERE channel_id = (SELECT id FROM channels WHERE youtube_channel_id = $1)',
      [youtubeChannelId],
    ),
  ).toEqual([]);
});

test('ignores retired default tag fields posted through the register action', async ({ page }) => {
  const youtubeChannelId = uniqueYoutubeChannelId();
  const displayName = `Legacy Fields ${uniqueSuffix()}`;
  await openChannels(page);

  const response = await postRegister(page, {
    youtubeChannelId,
    displayName,
    body_focus: randomUUID(),
    discipline: randomUUID(),
    experience_level: randomUUID(),
    equipment: randomUUID(),
  });

  expect(response.status()).toBeLessThan(400);
  expect(await channelCount(youtubeChannelId)).toBe(1);
  expect(
    await queryRows(
      'SELECT tag_id FROM channel_default_tags WHERE channel_id = (SELECT id FROM channels WHERE youtube_channel_id = $1)',
      [youtubeChannelId],
    ),
  ).toEqual([]);
  const metadata = await registrationAuditMetadata(youtubeChannelId);
  expect(metadata).not.toHaveProperty('defaults');
});

test('rejects a display name alone through the manual form and preserves the input', async ({
  page,
}) => {
  const displayName = `Display Name Only ${uniqueSuffix()}`;

  await openChannels(page);
  await openManualEntry(page);
  await manualForm(page).getByLabel('Display name', { exact: true }).fill(displayName);
  const status = await submitAndWait(
    page,
    manualForm(page).getByRole('button', { name: 'Register channel', exact: true }),
  );

  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
  await expectValidationAlert(page);
  await expect(manualForm(page).getByLabel('Display name', { exact: true })).toHaveValue(
    displayName,
  );
  expect(await channelCountForDisplayName(displayName)).toBe(0);
});

test('rejects a malformed manual channel id and preserves the submitted values', async ({
  page,
}) => {
  const displayName = `Manual Malformed ${uniqueSuffix()}`;
  const submittedChannelId = 'UCshort';

  await openChannels(page);
  const manualInput = await openManualEntry(page);
  await manualInput.fill(submittedChannelId);
  await manualForm(page).getByLabel('Display name', { exact: true }).fill(displayName);
  const status = await submitAndWait(
    page,
    manualForm(page).getByRole('button', { name: 'Register channel', exact: true }),
  );

  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
  await expectValidationAlert(page);
  const refreshedManualInput = await openManualEntry(page);
  await expect(refreshedManualInput).toHaveAttribute('aria-invalid', 'true');
  await expect(refreshedManualInput).toHaveValue(submittedChannelId);
  await expect(manualForm(page).getByLabel('Display name', { exact: true })).toHaveValue(
    displayName,
  );
  expect(await channelCount(submittedChannelId)).toBe(0);
});

test('registers a channel through the manual disclosure and audits the manual method', async ({
  page,
}) => {
  const youtubeChannelId = uniqueYoutubeChannelId();
  const displayName = `Manual Registered ${uniqueSuffix()}`;

  await openChannels(page);
  const manualInput = await openManualEntry(page);
  await manualInput.fill(youtubeChannelId);
  await manualForm(page).getByLabel('Display name', { exact: true }).fill(displayName);
  const status = await submitAndWait(
    page,
    manualForm(page).getByRole('button', { name: 'Register channel', exact: true }),
  );

  expect(status).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: displayName, exact: true })).toBeVisible();
  expect(await channelCount(youtubeChannelId)).toBe(1);
  const metadata = await registrationAuditMetadata(youtubeChannelId);
  expect(metadata.method).toBe('manual');
});

test('rejects a foreign-origin resolved registration post with 403 and creates nothing', async ({
  page,
}) => {
  const youtubeChannelId = uniqueYoutubeChannelId();
  const displayName = `Foreign Origin ${uniqueSuffix()}`;

  await openChannels(page);
  const response = await postRegister(
    page,
    { youtubeChannelId, displayName },
    'https://evil.example',
  );

  expect(response.status()).toBe(403);
  expect(await channelCount(youtubeChannelId)).toBe(0);
  expect(await auditCountForYoutube(youtubeChannelId, 'channel.registered')).toBe(0);
});

test('redirects an unauthenticated resolve post to login without writing a channel or resolving', async ({
  request,
}) => {
  const response = await request.post('/admin/channels?/resolve', {
    form: { channelInput: `@${fixtureResolvedHandle}` },
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  expect(await response.text()).not.toContain('Resolved Fixture Channel');
  expect(await channelCount(fixtureResolvedChannelId)).toBe(0);
  expect(await auditCountForYoutube(fixtureResolvedChannelId, 'channel.registered')).toBe(0);
});

test('rejects a foreign-origin resolve post with 403 and creates nothing', async ({ page }) => {
  await openChannels(page);
  const response = await postResolve(
    page,
    { channelInput: `@${fixtureResolvedHandle}` },
    'https://evil.example',
  );

  expect(response.status()).toBe(403);
  expect(await channelCount(fixtureResolvedChannelId)).toBe(0);
  expect(await auditCountForYoutube(fixtureResolvedChannelId, 'channel.registered')).toBe(0);
});

test('redirects a disabled admin resolve post to login without writing a channel', async ({
  page,
}) => {
  const email = uniqueEmail('channels-resolve-disabled');
  await createAdminAccount(TEST_DATABASE_URL, { email, password: e2eAdminPassword });
  await signInAs(page, email, e2eAdminPassword);
  await setAdminDisabled(TEST_DATABASE_URL, email, true);

  const response = await page.request.post('/admin/channels?/resolve', {
    form: { channelInput: `@${fixtureResolvedHandle}` },
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  expect(await channelCount(fixtureResolvedChannelId)).toBe(0);
  expect(await auditCountForYoutube(fixtureResolvedChannelId, 'channel.registered')).toBe(0);
});

test('redirects an unauthenticated register post to login without writing a channel', async ({
  request,
}) => {
  const youtubeChannelId = uniqueYoutubeChannelId();
  const response = await request.post('/admin/channels?/register', {
    form: {
      youtubeChannelId,
      displayName: `Anonymous Channel ${uniqueSuffix()}`,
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
      youtubeChannelId,
      displayName: `Disabled Admin Channel ${uniqueSuffix()}`,
    },
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  expect(await channelCount(youtubeChannelId)).toBe(0);
  expect(await auditCountForYoutube(youtubeChannelId, 'channel.registered')).toBe(0);
});

test('redirects an unauthenticated choose post to login without registering', async ({
  request,
}) => {
  const response = await postChoose(request, multiCandidateEntries(fixtureMultiSecondChannelId));

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  await expectNoMultiRegistration();
});

test('rejects a foreign-origin choose post with 403 after a same-origin choice', async ({
  page,
}) => {
  await openChannels(page);
  await resolveChannel(page, '@e2e-multi');
  const sameOriginStatus = await chooseCandidate(page, fixtureMultiSecondChannelId);
  expect(sameOriginStatus).toBeLessThan(400);

  const response = await postChoose(
    page.request,
    multiCandidateEntries(fixtureMultiSecondChannelId),
    'https://evil.example',
  );

  expect(response.status()).toBe(403);
  await expectNoMultiRegistration();
});

test('redirects a disabled admin choose post to login without registering', async ({ page }) => {
  const email = uniqueEmail('channels-choose-disabled');
  await createAdminAccount(TEST_DATABASE_URL, { email, password: e2eAdminPassword });
  await signInAs(page, email, e2eAdminPassword);
  await setAdminDisabled(TEST_DATABASE_URL, email, true);

  const response = await postChoose(
    page.request,
    multiCandidateEntries(fixtureMultiSecondChannelId),
  );

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  await expectNoMultiRegistration();
});

test('shows only display name, read-only identity and save on an existing channel', async ({
  page,
}) => {
  const channel = await insertChannelFixture();
  await openChannels(page);

  const form = updateFormFor(page, channel.displayName);
  await expect(form).toBeVisible();
  const displayNameInput = form.getByLabel('Display name', { exact: true });
  await expect(displayNameInput).toBeVisible();
  await expect(displayNameInput).toHaveValue(channel.displayName);
  await expect(displayNameInput).toHaveAttribute('required', '');
  await expect(form.locator('input[name="channelId"]')).toHaveValue(channel.id);
  await expect(form.locator('input[name="updatedAt"]')).not.toHaveValue('');
  await expect(form.getByRole('button', { name: 'Save changes', exact: true })).toBeVisible();
  await expectReadOnlyIdentity(form, channel.youtubeChannelId, channel.youtubeHandle);
  await expectNoDefaultControls(form);

  const statusForm = channelStatusFormFor(page, channel);
  await expect(statusForm).toBeVisible();
  await expect(statusForm.locator('input[name="channelId"]')).toHaveValue(channel.id);
  await expect(statusForm.locator('input[name="updatedAt"]')).not.toHaveValue('');
  await expect(
    statusForm.getByRole('button', { name: 'Disable channel', exact: true }),
  ).toBeVisible();
});

test('saves only the display name and leaves the channel status unchanged', async ({ page }) => {
  const channel = await insertChannelFixture();
  const displayName = `Renamed Channel ${uniqueSuffix()}`;
  await openChannels(page);

  const form = updateFormFor(page, channel.displayName);
  const loadedUpdatedAt = await formUpdatedAt(form);
  await form.getByLabel('Display name', { exact: true }).fill(displayName);
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Save changes', exact: true }),
  );

  expect(status).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: displayName, exact: true })).toBeVisible();
  const item = channelItem(page, displayName);
  await expect(item.getByText('Status: Enabled', { exact: true })).toBeVisible();
  const row = await queryRows(
    'SELECT display_name, enabled, updated_at FROM channels WHERE id = $1',
    [channel.id],
  );
  expect(row[0]?.display_name).toBe(displayName);
  expect(row[0]?.enabled).toBe(true);
  const updatedAt = new Date(row[0]?.updated_at as string | Date).toISOString();
  expect(updatedAt).not.toBe(loadedUpdatedAt);
  const events = await queryRows(
    "SELECT metadata FROM audit_events WHERE action = 'channel.updated' AND metadata->>'channelId' = $1",
    [channel.id],
  );
  expect(events).toHaveLength(1);
  const metadata = events[0]?.metadata as Record<string, unknown>;
  expect(metadata).toMatchObject({
    channelId: channel.id,
    youtubeChannelId: channel.youtubeChannelId,
    displayName,
    previousDisplayName: channel.displayName,
  });
  expect(metadata).not.toHaveProperty('defaults');
  expect(metadata).not.toHaveProperty('previousDefaults');
  expect(
    await queryRows('SELECT tag_id FROM channel_default_tags WHERE channel_id = $1', [channel.id]),
  ).toEqual([]);
});

test('rejects a stale display-name edit with a conflict and no change', async ({ page }) => {
  const channel = await insertChannelFixture();
  const firstDisplayName = `First Edit ${uniqueSuffix()}`;
  const staleDisplayName = `Stale Edit ${uniqueSuffix()}`;
  await openChannels(page);

  const form = updateFormFor(page, channel.displayName);
  const staleToken = await formUpdatedAt(form);
  await form.getByLabel('Display name', { exact: true }).fill(firstDisplayName);
  const firstStatus = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Save changes', exact: true }),
  );
  expect(firstStatus).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: firstDisplayName, exact: true })).toBeVisible();

  const response = await postEdit(page, {
    channelId: channel.id,
    displayName: staleDisplayName,
    updatedAt: staleToken,
  });

  expect(response.status()).toBe(409);
  const row = await queryRows('SELECT display_name, enabled FROM channels WHERE id = $1', [
    channel.id,
  ]);
  expect(row).toEqual([{ display_name: firstDisplayName, enabled: true }]);
  expect(
    await queryRows(
      "SELECT id FROM audit_events WHERE action = 'channel.updated' AND metadata->>'channelId' = $1",
      [channel.id],
    ),
  ).toHaveLength(1);
  expect(
    await queryRows('SELECT tag_id FROM channel_default_tags WHERE channel_id = $1', [channel.id]),
  ).toEqual([]);
});

test('rejects a stale status toggle with a conflict before changing the channel', async ({
  page,
}) => {
  const channel = await insertChannelFixture();
  await insertRoutineFixture(channel.id, `Stale Toggle Routine ${uniqueSuffix()}`, 'published');
  await openChannels(page);

  const form = channelStatusFormFor(page, channel);
  const staleToken = await formUpdatedAt(form);
  const firstStatus = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Disable channel', exact: true }),
  );
  expect(firstStatus).toBeLessThan(400);

  const response = await postStatus(page, {
    channelId: channel.id,
    enabled: 'true',
    updatedAt: staleToken,
  });

  expect(response.status()).toBe(409);
  expect(await channelEnabledState(channel.id)).toBe(false);
  expect(await routineStatusesFor(channel.id)).toEqual([{ status: 'unpublished', version: 2 }]);
  expect(await auditCountForYoutube(channel.youtubeChannelId, 'channel.disabled')).toBe(1);
  expect(await auditCountForYoutube(channel.youtubeChannelId, 'channel.enabled')).toBe(0);
});

test('rejects a foreign-origin edit and status change without changing the channel', async ({
  page,
}) => {
  const channel = await insertChannelFixture();
  await insertRoutineFixture(channel.id, `Foreign Origin Routine ${uniqueSuffix()}`, 'published');
  await openChannels(page);
  const editToken = await formUpdatedAt(updateFormFor(page, channel.displayName));
  const statusToken = await formUpdatedAt(channelStatusFormFor(page, channel));

  const editResponse = await postEdit(
    page,
    {
      channelId: channel.id,
      displayName: `Foreign Edit ${uniqueSuffix()}`,
      updatedAt: editToken,
    },
    'https://evil.example',
  );
  const statusResponse = await postStatus(
    page,
    { channelId: channel.id, enabled: 'false', updatedAt: statusToken },
    'https://evil.example',
  );

  expect(editResponse.status()).toBe(403);
  expect(statusResponse.status()).toBe(403);
  const row = await queryRows('SELECT display_name, enabled FROM channels WHERE id = $1', [
    channel.id,
  ]);
  expect(row).toEqual([{ display_name: channel.displayName, enabled: true }]);
  expect(await routineStatusesFor(channel.id)).toEqual([{ status: 'published', version: 1 }]);
  expect(await auditCountForYoutube(channel.youtubeChannelId, 'channel.updated')).toBe(0);
  expect(await auditCountForYoutube(channel.youtubeChannelId, 'channel.disabled')).toBe(0);
});

test('redirects an unauthenticated edit post to login without changing the channel', async ({
  request,
}) => {
  const channel = await insertChannelFixture();

  const response = await request.post('/admin/channels?/update', {
    form: {
      channelId: channel.id,
      displayName: `Anonymous Edit ${uniqueSuffix()}`,
      updatedAt: channel.updatedAt,
    },
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  const row = await queryRows('SELECT display_name FROM channels WHERE id = $1', [channel.id]);
  expect(row).toEqual([{ display_name: channel.displayName }]);
  expect(await auditCountForYoutube(channel.youtubeChannelId, 'channel.updated')).toBe(0);
});

test('redirects a disabled admin edit post to login without changing the channel', async ({
  page,
}) => {
  const channel = await insertChannelFixture();
  const email = uniqueEmail('channels-edit-disabled');
  await createAdminAccount(TEST_DATABASE_URL, { email, password: e2eAdminPassword });
  await signInAs(page, email, e2eAdminPassword);
  await setAdminDisabled(TEST_DATABASE_URL, email, true);

  const response = await page.request.post('/admin/channels?/update', {
    form: {
      channelId: channel.id,
      displayName: `Disabled Admin Edit ${uniqueSuffix()}`,
      updatedAt: channel.updatedAt,
    },
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  const row = await queryRows('SELECT display_name FROM channels WHERE id = $1', [channel.id]);
  expect(row).toEqual([{ display_name: channel.displayName }]);
  expect(await auditCountForYoutube(channel.youtubeChannelId, 'channel.updated')).toBe(0);
});

test('operates the reduced edit form with the keyboard, visible focus, narrow viewport and axe', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const channel = await insertChannelFixture();
  const displayName = `Keyboard Edit ${uniqueSuffix()}`;
  await page.setViewportSize({ width: 375, height: 667 });
  await openChannels(page);

  const form = updateFormFor(page, channel.displayName);
  const displayNameInput = form.getByLabel('Display name', { exact: true });
  const saveButton = form.getByRole('button', { name: 'Save changes', exact: true });
  for (const control of [displayNameInput, saveButton]) {
    await expect(control).toBeVisible();
    const box = await control.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(375 + 1);
  }

  await tabUntilFocused(page, displayNameInput);
  await expect(displayNameInput).toBeFocused();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(displayName);
  await tabUntilFocused(page, saveButton);
  await expect(saveButton).toBeFocused();
  const focusStyle = await saveButton.evaluate((element) => {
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
  await expect(page.getByRole('heading', { name: displayName, exact: true })).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('resolves a channel and registers it with the keyboard only', async ({ page }) => {
  test.setTimeout(120_000);
  const youtubeChannelId = uniqueYoutubeChannelId();
  const displayName = `Keyboard Channel ${uniqueSuffix()}`;

  await openChannels(page);
  const form = resolveForm(page);
  const resolveInputControl = form.getByLabel('YouTube channel URL or handle', { exact: true });
  const resolveButton = form.getByRole('button', { name: 'Resolve channel', exact: true });

  await tabUntilFocused(page, resolveInputControl);
  await expect(resolveInputControl).toBeFocused();
  await page.keyboard.type(channelUrl(youtubeChannelId));
  await tabUntilFocused(page, resolveButton);
  await expect(resolveButton).toBeFocused();
  const focusStyle = await resolveButton.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      boxShadow: style.boxShadow,
    };
  });
  expect(focusStyle.outlineStyle !== 'none' || focusStyle.boxShadow !== 'none').toBe(true);
  const resolveResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/admin/channels',
  );
  await page.keyboard.press('Enter');
  expect((await resolveResponse).status()).toBeLessThan(400);

  const registerMode = resolvedForm(page);
  const displayNameInput = registerMode.getByLabel('Display name', { exact: true });
  const registerButton = registerMode.getByRole('button', {
    name: 'Register channel',
    exact: true,
  });
  await expect(enabledCheckbox(registerMode)).toBeVisible();
  await expect(enabledCheckbox(registerMode)).toBeChecked();
  await tabUntilFocused(page, displayNameInput);
  await expect(displayNameInput).toBeFocused();
  await displayNameInput.fill(displayName);
  await tabUntilFocused(page, registerButton);
  await expect(registerButton).toBeFocused();
  const registerResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/admin/channels',
  );
  await page.keyboard.press('Enter');
  expect((await registerResponse).status()).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: displayName, exact: true })).toBeVisible();
  expect(await channelCount(youtubeChannelId)).toBe(1);
});

test('resolve and resolved states have no axe accessibility violations', async ({ page }) => {
  test.setTimeout(120_000);
  await openChannels(page);
  await expect(resolveInput(page)).toBeVisible();
  const resolveResults = await new AxeBuilder({ page }).analyze();
  expect(resolveResults.violations).toEqual([]);

  await resolveChannel(page, `@${fixtureResolvedHandle}`);
  await expect(resolvedForm(page)).toBeVisible();
  await expect(resolvedCanonicalInput(page)).toBeVisible();
  await expect(enabledCheckbox(resolvedForm(page))).toBeVisible();
  const resolvedResults = await new AxeBuilder({ page }).analyze();
  expect(resolvedResults.violations).toEqual([]);
});

test('renders resolved and candidate display names as encoded text instead of markup', async ({
  page,
}) => {
  let dialogSeen = false;
  page.on('dialog', async (dialog) => {
    dialogSeen = true;
    await dialog.dismiss();
  });

  await openChannels(page);
  await resolveChannel(page, '@e2e-encoded');
  const form = resolvedForm(page);
  await expect(form.getByLabel('Display name', { exact: true })).toHaveValue(
    `<img src=x onerror="alert('encoded')"> Encoded Fixture`,
  );
  await expect(form.locator('img')).toHaveCount(0);
  await expect(form.locator('script')).toHaveCount(0);
  const displayName = `Encoded Registered ${uniqueSuffix()}`;
  await form.getByLabel('Display name', { exact: true }).fill(displayName);
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Register channel', exact: true }),
  );
  expect(status).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: displayName, exact: true })).toBeVisible();

  await resolveChannel(page, '@e2e-multi');
  const candidates = candidateForm(page);
  await expect(candidates.getByText(/First Candidate/)).toBeVisible();
  await expect(candidates.locator('img')).toHaveCount(0);
  await expect(candidates.locator('script')).toHaveCount(0);
  await expect(candidateSubmit(page)).toBeVisible();
  await candidates
    .locator(`input[name="candidateId"][value="${fixtureMultiFirstChannelId}"]`)
    .check();
  const chooseStatus = await submitAndWait(page, candidateSubmit(page));
  expect(chooseStatus).toBeLessThan(400);
  const chosen = resolvedForm(page);
  await expect(chosen).toBeVisible();
  await expect(chosen.getByLabel('Display name', { exact: true })).toHaveValue(
    fixtureMultiFirstDisplayName,
  );
  await expect(chosen.getByLabel('Display name', { exact: true })).toHaveJSProperty(
    'readOnly',
    false,
  );
  await expect(chosen.locator('img')).toHaveCount(0);
  await expect(chosen.locator('script')).toHaveCount(0);
  expect(dialogSeen).toBe(false);
  expect(await channelCount(fixtureMultiFirstChannelId)).toBe(0);
  expect(await channelCount(fixtureEncodedChannelId)).toBe(1);
});

test('resolve and resolved controls remain usable on a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openChannels(page);
  const form = resolveForm(page);
  const input = resolveInput(page);
  const button = form.getByRole('button', { name: 'Resolve channel', exact: true });
  const manualInput = await openManualEntry(page);

  for (const control of [input, button, manualInput]) {
    await expect(control).toBeVisible();
    const box = await control.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(375 + 1);
  }

  await resolveChannel(page, `@${fixtureResolvedHandle}`);
  const registerMode = resolvedForm(page);
  const canonicalInput = resolvedCanonicalInput(page);
  const displayNameInput = registerMode.getByLabel('Display name', { exact: true });
  const registerButton = registerMode.getByRole('button', {
    name: 'Register channel',
    exact: true,
  });
  for (const control of [
    canonicalInput,
    displayNameInput,
    enabledCheckbox(registerMode),
    registerButton,
  ]) {
    await expect(control).toBeVisible();
    const box = await control.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(375 + 1);
  }
});

test('selects a candidate with the keyboard, shows visible focus and reaches the resolved form', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openChannels(page);
  const resolveInputControl = resolveInput(page);
  const resolveButton = resolveForm(page).getByRole('button', {
    name: 'Resolve channel',
    exact: true,
  });

  await tabUntilFocused(page, resolveInputControl);
  await page.keyboard.type('@e2e-multi');
  await tabUntilFocused(page, resolveButton);
  const resolveResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/admin/channels',
  );
  await page.keyboard.press('Enter');
  expect((await resolveResponse).status()).toBeLessThan(400);

  const form = candidateForm(page);
  await expect(form).toBeVisible();
  const radios = form.getByRole('radio');
  await expect(radios).toHaveCount(2);
  const firstRadio = radios.nth(0);
  const secondRadio = radios.nth(1);
  await tabUntilFocused(page, firstRadio);
  await expect(firstRadio).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(secondRadio).toBeChecked();
  await expect(secondRadio).toBeFocused();
  await expect(form.getByRole('radio', { checked: true })).toHaveCount(1);
  const focusStyle = await secondRadio.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      boxShadow: style.boxShadow,
    };
  });
  expect(focusStyle.outlineStyle !== 'none' || focusStyle.boxShadow !== 'none').toBe(true);

  const submit = candidateSubmit(page);
  await expect(submit).toBeVisible();
  await tabUntilFocused(page, submit);
  await expect(submit).toBeFocused();
  const chooseResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/admin/channels',
  );
  await page.keyboard.press('Enter');
  expect((await chooseResponse).status()).toBeLessThan(400);
  await expect(resolvedForm(page)).toBeVisible();
  await expect(resolvedCanonicalInput(page)).toHaveValue(fixtureMultiSecondChannelId);
});

test('candidate state has no axe accessibility violations', async ({ page }) => {
  test.setTimeout(120_000);
  await openChannels(page);
  await resolveChannel(page, '@e2e-multi');

  await expect(candidateForm(page)).toBeVisible();
  await expect(candidateSubmit(page)).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('keeps every candidate control inside a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openChannels(page);
  await resolveChannel(page, '@e2e-multi');
  const form = candidateForm(page);
  await expect(form).toBeVisible();
  const controls = [
    ...(await form.getByRole('radio').all()),
    ...(await form.locator('label').all()),
    candidateSubmit(page),
  ];

  for (const control of controls) {
    await expect(control).toBeVisible();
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
    form: {
      channelId: channel.id,
      enabled: 'false',
      updatedAt: await channelUpdatedAt(channel.id),
    },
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

  const status = await submitInjectedChannelStatusForm(
    page,
    randomUUID(),
    'false',
    new Date(0).toISOString(),
  );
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

  const status = await submitInjectedChannelStatusForm(
    page,
    channel.id,
    'sideways',
    await channelUpdatedAt(channel.id),
  );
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
    name: 'Save changes',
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
    form: {
      channelId: channel.id,
      enabled: 'false',
      updatedAt: await channelUpdatedAt(channel.id),
    },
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
    form: {
      channelId: channel.id,
      enabled: 'false',
      updatedAt: await channelUpdatedAt(channel.id),
    },
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  expect(await channelEnabledState(channel.id)).toBe(true);
  expect(await routineStatusesFor(channel.id)).toEqual([{ status: 'published', version: 1 }]);
  expect(await auditCountForYoutube(channel.youtubeChannelId, 'channel.disabled')).toBe(0);
});
