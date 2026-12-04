import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import pg from 'pg';
import { CHANNEL_YOUTUBE_ID } from '../../src/lib/catalog-fixture';
import type { Tag, TagKind } from '../../src/lib/taxonomy';
import { createAdminAccount, setAdminDisabled } from '../../src/lib/server/admin';
import { createTag } from '../../src/lib/server/taxonomy';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const seededAdmin = { email: 'admin@freeflow.test', password: 'freeflow-test-admin-password' };
const e2eAdminPassword = 'freeflow-channels-e2e-password';
const appOrigin = 'http://127.0.0.1:4173';
const duplicateMessage = 'That YouTube channel is already allowlisted.';
const invalidChannelIdMessage = 'Enter a valid YouTube channel ID.';
const missingDisplayNameMessage = 'Enter a display name.';
const invalidDefaultMessage = 'Choose valid default tags for each kind.';
const unknownChannelMessage = 'The channel could not be found.';

let seededAdminIdPromise: Promise<string> | undefined;

function uniqueSuffix(): string {
  return randomUUID();
}

function uniqueYoutubeChannelId(): string {
  return `UC-${randomUUID()}`;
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
  return channelItem(page, displayName).getByRole('form', {
    name: `Defaults for ${displayName}`,
    exact: true,
  });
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

async function fillRegisterFields(
  page: Page,
  youtubeChannelId: string,
  displayName: string,
): Promise<void> {
  const form = registerForm(page);
  await form.getByLabel('YouTube channel ID', { exact: true }).fill(youtubeChannelId);
  await form.getByLabel('Display name', { exact: true }).fill(displayName);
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
  await expect(form.getByLabel('YouTube channel ID', { exact: true })).toBeVisible();
  await expect(form.getByLabel('Display name', { exact: true })).toBeVisible();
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
  await fillRegisterFields(page, youtubeChannelId, displayName);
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
    defaults: Array<{ kind: string; tagId: string; tagName: string }>;
  };
  expect(metadata.youtubeChannelId).toBe(youtubeChannelId);
  expect(metadata.defaults).toEqual(
    expect.arrayContaining([
      { kind: 'body_focus', tagId: bodyTag.id, tagName: bodyTag.name },
      { kind: 'equipment', tagId: equipmentTag.id, tagName: equipmentTag.name },
    ]),
  );
  const serialised = JSON.stringify(metadata);
  expect(serialised).not.toContain(TEST_DATABASE_URL);
  expect(serialised).not.toContain(seededAdmin.password);
});

test('rejects a duplicate channel id and focuses the error alert', async ({ page }) => {
  const suffix = uniqueSuffix();
  const disciplineTag = await createFixtureTag('discipline', 'Duplicate Discipline', suffix);

  await openChannels(page);
  const form = registerForm(page);
  await fillRegisterFields(page, CHANNEL_YOUTUBE_ID, `Duplicate Channel ${suffix}`);
  await checkDefault(form, 'Discipline defaults', disciplineTag.name);
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Allowlist channel', exact: true }),
  );

  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
  const alert = page.locator('#channels-error');
  await expect(alert).toHaveAttribute('role', 'alert');
  await expect(alert).toHaveAttribute('tabindex', '-1');
  await expect(alert).toHaveText(duplicateMessage);
  await expect(alert).toBeFocused();
  const channelIdInput = registerForm(page).getByLabel('YouTube channel ID', { exact: true });
  await expect(channelIdInput).toHaveAttribute('aria-invalid', 'true');
  await expect(channelIdInput).toHaveAttribute('aria-describedby', /channels-error/);
  expect(await channelCount(CHANNEL_YOUTUBE_ID)).toBe(1);
  expect(await auditCountForYoutube(CHANNEL_YOUTUBE_ID, 'channel.registered')).toBe(0);
});

test('rejects a channel id outside the allowed pattern and focuses the error alert', async ({
  page,
}) => {
  const suffix = uniqueSuffix();
  const bodyTag = await createFixtureTag('body_focus', 'Invalid Id Body', suffix);

  await openChannels(page);
  const form = registerForm(page);
  await fillRegisterFields(page, 'ab', `Invalid Channel ${suffix}`);
  await checkDefault(form, 'Body focus defaults', bodyTag.name);
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Allowlist channel', exact: true }),
  );

  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
  const alert = page.locator('#channels-error');
  await expect(alert).toHaveText(invalidChannelIdMessage);
  await expect(alert).toBeFocused();
  const channelIdInput = registerForm(page).getByLabel('YouTube channel ID', { exact: true });
  await expect(channelIdInput).toHaveAttribute('aria-invalid', 'true');
  await expect(channelIdInput).toHaveAttribute('aria-describedby', /channels-error/);
  expect(await channelCount('ab')).toBe(0);
});

test('rejects a whitespace-only display name and focuses the error alert', async ({ page }) => {
  const suffix = uniqueSuffix();
  const bodyTag = await createFixtureTag('body_focus', 'Missing Name Body', suffix);
  const youtubeChannelId = uniqueYoutubeChannelId();

  await openChannels(page);
  const form = registerForm(page);
  await fillRegisterFields(page, youtubeChannelId, '   ');
  await checkDefault(form, 'Body focus defaults', bodyTag.name);
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Allowlist channel', exact: true }),
  );

  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
  const alert = page.locator('#channels-error');
  await expect(alert).toHaveText(missingDisplayNameMessage);
  await expect(alert).toBeFocused();
  const displayNameInput = registerForm(page).getByLabel('Display name', { exact: true });
  await expect(displayNameInput).toHaveAttribute('aria-invalid', 'true');
  await expect(displayNameInput).toHaveAttribute('aria-describedby', /channels-error/);
  expect(await channelCount(youtubeChannelId)).toBe(0);
});

test('rejects a cross-kind default tag submitted through the register action', async ({ page }) => {
  const suffix = uniqueSuffix();
  const disciplineTag = await createFixtureTag('discipline', 'Tampered Discipline', suffix);
  const youtubeChannelId = uniqueYoutubeChannelId();
  await openChannels(page);

  const response = await page.request.post('/admin/channels?/register', {
    form: {
      youtubeChannelId,
      displayName: `Cross Kind Channel ${suffix}`,
      body_focus: disciplineTag.id,
    },
    headers: { accept: 'text/html', origin: appOrigin },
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
    form: { youtubeChannelId, displayName: `Anonymous Channel ${suffix}` },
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
    form: { youtubeChannelId, displayName: `Disabled Admin Channel ${suffix}` },
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  expect(await channelCount(youtubeChannelId)).toBe(0);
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
  await fillRegisterFields(page, youtubeChannelId, displayName);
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
  const suffix = uniqueSuffix();
  const bodyTag = await createFixtureTag('body_focus', 'Keyboard Body', suffix);
  const youtubeChannelId = uniqueYoutubeChannelId();
  const displayName = `Keyboard Channel ${suffix}`;

  await openChannels(page);
  const form = registerForm(page);
  const channelIdInput = form.getByLabel('YouTube channel ID', { exact: true });
  const displayNameInput = form.getByLabel('Display name', { exact: true });
  const bodyCheckbox = defaultGroup(form, 'Body focus defaults').getByRole('checkbox', {
    name: bodyTag.name,
    exact: true,
  });
  const submitButton = form.getByRole('button', { name: 'Allowlist channel', exact: true });

  await tabUntilFocused(page, channelIdInput);
  await expect(channelIdInput).toBeFocused();
  await page.keyboard.type(youtubeChannelId);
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
});

test('channel allowlist page has no axe accessibility violations', async ({ page }) => {
  test.setTimeout(120_000);
  await openChannels(page);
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
  await fillRegisterFields(page, youtubeChannelId, displayName);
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
  await expect(form.getByLabel('YouTube channel ID', { exact: true })).toBeVisible();
  await expect(form.getByLabel('Display name', { exact: true })).toBeVisible();
  await expect(defaultGroup(form, 'Body focus defaults')).toBeVisible();
  await expect(form.getByRole('button', { name: 'Allowlist channel', exact: true })).toBeVisible();
});
