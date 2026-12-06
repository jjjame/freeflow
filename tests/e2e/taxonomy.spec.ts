import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import pg from 'pg';
import { createAdminAccount, setAdminDisabled } from '../../src/lib/server/admin';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const seededAdmin = { email: 'admin@freeflow.test', password: 'freeflow-test-admin-password' };
const e2eAdminPassword = 'freeflow-taxonomy-e2e-password';
const appOrigin = 'http://127.0.0.1:4173';
const slugConflictMessage = 'A tag with that slug already exists. Choose a different name.';
const invalidNameMessage = 'Enter a name with at least one Latin letter or digit.';

let uniqueSequence = 0;

function uniqueSuffix(testInfo: TestInfo): string {
  uniqueSequence += 1;
  const project = testInfo.project.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  return `${project}-${Date.now()}-${process.pid}-${testInfo.workerIndex}-${testInfo.retry}-${uniqueSequence}`;
}

function normalizedName(name: string): string {
  return name.trim().toLowerCase();
}

function slugFor(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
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

async function signIn(page: Page): Promise<void> {
  await page.goto('/admin/login');
  await page.getByLabel(/^email/i).fill(seededAdmin.email);
  await page.getByLabel(/^password/i).fill(seededAdmin.password);
  await Promise.all([
    page.waitForURL(/\/admin$/),
    page.getByRole('button', { name: 'Sign in' }).click(),
  ]);
}

async function openTaxonomy(page: Page): Promise<void> {
  await signIn(page);
  await page.getByRole('link', { name: 'Taxonomy', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/taxonomy$/);
  await expect(page.getByRole('heading', { name: 'Routine taxonomy', exact: true })).toBeVisible();
}

function createForm(page: Page): Locator {
  return page.getByRole('form', { name: 'Add tag', exact: true });
}

function tagItem(page: Page, name: string): Locator {
  return page.getByRole('listitem').filter({ has: page.getByText(name, { exact: true }) });
}

function editGroup(page: Page, name: string): Locator {
  return page.getByRole('group', { name: `Edit ${name}`, exact: true });
}

async function submitAndWait(page: Page, button: Locator): Promise<number> {
  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.startsWith('/admin/taxonomy'),
  );
  await button.click();
  const response = await responsePromise;
  return response.status();
}

async function createTag(
  page: Page,
  input: { kind: string; name: string; parentName?: string },
): Promise<void> {
  const form = createForm(page);
  await form.getByLabel('Kind', { exact: true }).selectOption(input.kind);
  await form.getByLabel('Name', { exact: true }).fill(input.name);
  if (input.parentName) {
    await form
      .getByLabel('Parent tag (body focus only)', { exact: true })
      .selectOption({ label: input.parentName });
  }
  const status = await submitAndWait(
    page,
    form.getByRole('button', { name: 'Add tag', exact: true }),
  );
  expect(status).toBeLessThan(400);
}

async function submitExpectingFailure(page: Page, button: Locator): Promise<number> {
  const status = await submitAndWait(page, button);
  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
  await expect(page.getByRole('alert').first()).toBeVisible();
  return status;
}

async function expectInvalidNameControl(page: Page): Promise<Locator> {
  const nameInput = createForm(page).getByLabel('Name', { exact: true });
  await expect(nameInput).toHaveAttribute('aria-invalid', 'true');
  const describedBy = (await nameInput.getAttribute('aria-describedby')) ?? '';
  expect(describedBy).not.toBe('');
  const message = page.locator(`[id="${describedBy}"]`);
  await expect(message).toBeVisible();
  await expect(message).not.toBeEmpty();
  await expect(message).toHaveAttribute('role', 'alert');
  const focusIsValid = await page.evaluate(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) {
      return false;
    }
    const invalid = document.querySelector('[aria-invalid="true"]');
    return active === invalid || active.getAttribute('role') === 'alert';
  });
  expect(focusIsValid).toBe(true);
  return message;
}

async function pressSubmitAndWait(page: Page): Promise<number> {
  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.startsWith('/admin/taxonomy'),
  );
  await page.keyboard.press('Enter');
  const response = await responsePromise;
  return response.status();
}

async function expectTagState(page: Page, name: string, parent: string): Promise<void> {
  const item = tagItem(page, name);
  await expect(item).toHaveCount(1);
  await expect(item).toContainText(`Normalized: ${normalizedName(name)}`);
  await expect(item).toContainText(`Slug: ${slugFor(name)}`);
  await expect(item).toContainText(`Parent: ${parent}`);
}

async function tabUntilFocused(page: Page, target: Locator, maximumSteps = 80): Promise<void> {
  for (let step = 0; step < maximumSteps; step += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) {
      return;
    }
    await page.keyboard.press('Tab');
  }
}

test('reaches routine taxonomy from the admin area', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('link', { name: 'Taxonomy', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Taxonomy', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/taxonomy$/);
  await expect(page.getByRole('heading', { name: 'Routine taxonomy', exact: true })).toBeVisible();
  await expect(createForm(page)).toBeVisible();
});

test('creates flat tags and a nested body-focus pair through the forms', async ({
  page,
}, testInfo) => {
  const suffix = uniqueSuffix(testInfo);
  const disciplineName = `Discipline ${suffix}`;
  const experienceName = `Experience ${suffix}`;
  const equipmentName = `Equipment ${suffix}`;
  const parentName = `Body Parent ${suffix}`;
  const childName = `Body Child ${suffix}`;

  await openTaxonomy(page);
  await createTag(page, { kind: 'body_focus', name: parentName });
  await createTag(page, { kind: 'body_focus', name: childName, parentName });
  await createTag(page, { kind: 'discipline', name: disciplineName });
  await createTag(page, { kind: 'experience_level', name: experienceName });
  await createTag(page, { kind: 'equipment', name: equipmentName });

  await expectTagState(page, parentName, 'None');
  await expectTagState(page, childName, parentName);
  await expectTagState(page, disciplineName, 'None');
  await expectTagState(page, experienceName, 'None');
  await expectTagState(page, equipmentName, 'None');
});

test('rejects a duplicate name that differs only by whitespace and case', async ({
  page,
}, testInfo) => {
  const suffix = uniqueSuffix(testInfo);
  const name = `Duplicate ${suffix}`;
  const duplicateName = `  ${name.toUpperCase()}  `;

  await openTaxonomy(page);
  await createTag(page, { kind: 'discipline', name });

  const form = createForm(page);
  await form.getByLabel('Kind', { exact: true }).selectOption('discipline');
  await form.getByLabel('Name', { exact: true }).fill(duplicateName);
  await submitExpectingFailure(page, form.getByRole('button', { name: 'Add tag', exact: true }));

  await expect(page.getByText(`Normalized: ${normalizedName(name)}`, { exact: true })).toHaveCount(
    1,
  );
  await expectTagState(page, name, 'None');

  const nameInput = createForm(page).getByLabel('Name', { exact: true });
  await expect(nameInput).toHaveAttribute('aria-invalid', 'true');
  const describedBy = (await nameInput.getAttribute('aria-describedby')) ?? '';
  expect(describedBy).not.toBe('');
  const message = page.locator(`[id="${describedBy}"]`);
  await expect(message).toBeVisible();
  await expect(message).not.toBeEmpty();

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

test('rejects a self-parent edit and preserves the tree', async ({ page }, testInfo) => {
  const suffix = uniqueSuffix(testInfo);
  const parentName = `Self Root ${suffix}`;
  const childName = `Self Child ${suffix}`;

  await openTaxonomy(page);
  await createTag(page, { kind: 'body_focus', name: parentName });
  await createTag(page, { kind: 'body_focus', name: childName, parentName });

  const group = editGroup(page, parentName);
  await group
    .getByLabel('Parent tag (body focus only)', { exact: true })
    .selectOption({ label: parentName });
  await submitExpectingFailure(
    page,
    group.getByRole('button', { name: 'Save changes', exact: true }),
  );

  await expectTagState(page, parentName, 'None');
  await expectTagState(page, childName, parentName);
});

test('rejects a longer hierarchy cycle edit and preserves the tree', async ({ page }, testInfo) => {
  const suffix = uniqueSuffix(testInfo);
  const rootName = `Cycle Root ${suffix}`;
  const childName = `Cycle Child ${suffix}`;
  const grandchildName = `Cycle Grandchild ${suffix}`;

  await openTaxonomy(page);
  await createTag(page, { kind: 'body_focus', name: rootName });
  await createTag(page, { kind: 'body_focus', name: childName, parentName: rootName });
  await createTag(page, { kind: 'body_focus', name: grandchildName, parentName: childName });

  const group = editGroup(page, rootName);
  await group
    .getByLabel('Parent tag (body focus only)', { exact: true })
    .selectOption({ label: grandchildName });
  await submitExpectingFailure(
    page,
    group.getByRole('button', { name: 'Save changes', exact: true }),
  );

  await expectTagState(page, rootName, 'None');
  await expectTagState(page, childName, rootName);
  await expectTagState(page, grandchildName, childName);
});

test('requires reassigning a child before deleting its parent', async ({ page }, testInfo) => {
  const suffix = uniqueSuffix(testInfo);
  const parentName = `Delete Parent ${suffix}`;
  const childName = `Delete Child ${suffix}`;

  await openTaxonomy(page);
  await createTag(page, { kind: 'body_focus', name: parentName });
  await createTag(page, { kind: 'body_focus', name: childName, parentName });

  await submitExpectingFailure(
    page,
    tagItem(page, parentName).getByRole('button', { name: `Delete ${parentName}`, exact: true }),
  );
  await expectTagState(page, parentName, 'None');
  await expectTagState(page, childName, parentName);

  const childGroup = editGroup(page, childName);
  await childGroup.getByLabel('Parent tag (body focus only)', { exact: true }).selectOption('');
  const updateStatus = await submitAndWait(
    page,
    childGroup.getByRole('button', { name: 'Save changes', exact: true }),
  );
  expect(updateStatus).toBeLessThan(400);
  await expectTagState(page, childName, 'None');

  const deleteStatus = await submitAndWait(
    page,
    tagItem(page, parentName).getByRole('button', { name: `Delete ${parentName}`, exact: true }),
  );
  expect(deleteStatus).toBeLessThan(400);
  await expect(tagItem(page, parentName)).toHaveCount(0);
  await expectTagState(page, childName, 'None');
});

test('redirects an unauthenticated taxonomy mutation to login without changing data', async ({
  request,
}, testInfo) => {
  const suffix = uniqueSuffix(testInfo);
  const name = `Anonymous ${suffix}`;

  const response = await request.post('/admin/taxonomy?/create', {
    form: { kind: 'discipline', name, parentId: '' },
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  const rows = await queryRows('SELECT id FROM tags WHERE normalized_name = $1', [
    normalizedName(name),
  ]);
  expect(rows).toEqual([]);
});

test('redirects a disabled admin taxonomy mutation to login without changing data', async ({
  page,
}, testInfo) => {
  const suffix = uniqueSuffix(testInfo);
  const name = `Disabled Admin ${suffix}`;
  const email = `taxonomy-disabled-${suffix}@freeflow.test`;
  await createAdminAccount(TEST_DATABASE_URL, { email, password: e2eAdminPassword });

  await page.goto('/admin/login');
  await page.getByLabel(/^email/i).fill(email);
  await page.getByLabel(/^password/i).fill(e2eAdminPassword);
  await Promise.all([
    page.waitForURL(/\/admin$/),
    page.getByRole('button', { name: 'Sign in' }).click(),
  ]);
  await setAdminDisabled(TEST_DATABASE_URL, email, true);

  const response = await page.request.post('/admin/taxonomy?/create', {
    form: { kind: 'discipline', name, parentId: '' },
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  const rows = await queryRows('SELECT id FROM tags WHERE normalized_name = $1', [
    normalizedName(name),
  ]);
  expect(rows).toEqual([]);
});

test('creates a tag with the keyboard and focuses the first invalid control', async ({
  page,
}, testInfo) => {
  const suffix = uniqueSuffix(testInfo);
  const name = `Keyboard ${suffix}`;

  await openTaxonomy(page);
  const nameInput = createForm(page).getByLabel('Name', { exact: true });
  const submitButton = createForm(page).getByRole('button', { name: 'Add tag', exact: true });

  await tabUntilFocused(page, nameInput);
  await expect(nameInput).toBeFocused();
  await page.keyboard.type('   ');
  await tabUntilFocused(page, submitButton);
  await expect(submitButton).toBeFocused();
  const failedStatus = await pressSubmitAndWait(page);
  expect(failedStatus).toBeGreaterThanOrEqual(400);
  expect(failedStatus).toBeLessThan(500);
  await expect(page.getByRole('alert').first()).toBeVisible();

  await expect
    .poll(() =>
      page.evaluate(() => {
        const active = document.activeElement;
        if (!(active instanceof HTMLElement)) {
          return false;
        }
        const invalid = document.querySelector('[aria-invalid="true"]');
        return active === invalid || active.getAttribute('role') === 'alert';
      }),
    )
    .toBe(true);

  const correctedName = createForm(page).getByLabel('Name', { exact: true });
  if (!(await correctedName.evaluate((element) => element === document.activeElement))) {
    await tabUntilFocused(page, correctedName);
  }
  await expect(correctedName).toBeFocused();
  await page.keyboard.press('Control+A');
  await page.keyboard.type(name);
  await tabUntilFocused(page, submitButton);
  await expect(submitButton).toBeFocused();
  const createdStatus = await pressSubmitAndWait(page);
  expect(createdStatus).toBeLessThan(400);

  await expectTagState(page, name, 'None');
});

test('taxonomy page has no axe accessibility violations', async ({ page }) => {
  test.setTimeout(120_000);
  await openTaxonomy(page);
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('taxonomy remains usable on a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openTaxonomy(page);
  const form = createForm(page);
  await expect(form.getByLabel('Kind', { exact: true })).toBeVisible();
  await expect(form.getByLabel('Name', { exact: true })).toBeVisible();
  await expect(form.getByRole('button', { name: 'Add tag', exact: true })).toBeVisible();
});

test('taxonomy controls meet the minimum touch target size', async ({ page }) => {
  await openTaxonomy(page);
  const form = createForm(page);
  const controls = [
    form.getByLabel('Kind', { exact: true }),
    form.getByLabel('Name', { exact: true }),
    form.getByLabel('Parent tag (body focus only)', { exact: true }),
    form.getByRole('button', { name: 'Add tag', exact: true }),
  ];

  for (const control of controls) {
    const box = await control.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
  }
});

test('taxonomy controls show a visible focus indication', async ({ page }) => {
  await openTaxonomy(page);
  const nameInput = createForm(page).getByLabel('Name', { exact: true });
  await tabUntilFocused(page, nameInput);
  await expect(nameInput).toBeFocused();
  const focusStyle = await nameInput.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      boxShadow: style.boxShadow,
    };
  });
  const visibleOutline = focusStyle.outlineStyle !== 'none' && focusStyle.outlineWidth !== '0px';
  expect(visibleOutline || focusStyle.boxShadow !== 'none').toBe(true);
});

test('rejects a distinct name with an existing slug and focuses the name control', async ({
  page,
}, testInfo) => {
  const suffix = uniqueSuffix(testInfo);
  const originalName = `Slug Collision ${suffix}`;
  const conflictingName = `Slug-Collision ${suffix}`;

  await openTaxonomy(page);
  await createTag(page, { kind: 'discipline', name: originalName });

  const form = createForm(page);
  await form.getByLabel('Kind', { exact: true }).selectOption('discipline');
  await form.getByLabel('Name', { exact: true }).fill(conflictingName);
  await submitExpectingFailure(page, form.getByRole('button', { name: 'Add tag', exact: true }));

  const message = await expectInvalidNameControl(page);
  await expect(message).toHaveText(slugConflictMessage);
  await expect(tagItem(page, originalName)).toHaveCount(1);
  await expect(
    page.getByText(`Normalized: ${normalizedName(originalName)}`, { exact: true }),
  ).toHaveCount(1);
  await expect(tagItem(page, conflictingName)).toHaveCount(0);
});

test('rejects a non-Latin-only name without creating a tag', async ({ page }) => {
  const name = '瑜伽';
  const normalized = normalizedName(name);
  const deleteLeftover = () =>
    queryRows('DELETE FROM tags WHERE normalized_name = $1 AND slug = $2', [normalized, '']);

  await deleteLeftover();
  try {
    await openTaxonomy(page);
    const form = createForm(page);
    await form.getByLabel('Kind', { exact: true }).selectOption('discipline');
    await form.getByLabel('Name', { exact: true }).fill(name);
    await submitExpectingFailure(page, form.getByRole('button', { name: 'Add tag', exact: true }));

    const message = await expectInvalidNameControl(page);
    await expect(message).toHaveText(invalidNameMessage);
    const rows = await queryRows('SELECT id FROM tags WHERE normalized_name = $1', [
      normalizedName(name),
    ]);
    expect(rows).toEqual([]);
    await expect(tagItem(page, name)).toHaveCount(0);
  } finally {
    await deleteLeftover();
  }
});
