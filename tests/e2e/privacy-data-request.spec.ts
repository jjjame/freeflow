import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import pg from 'pg';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

async function queryRows(text: string): Promise<Record<string, unknown>[]> {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  try {
    const result = await pool.query(text);
    return result.rows as Record<string, unknown>[];
  } finally {
    await pool.end();
  }
}

function clearDataControl(page: Page): Locator {
  return page
    .getByRole('button', { name: /clear my data/i })
    .or(page.getByRole('link', { name: /clear my data/i }));
}

async function tabUntilFocused(page: Page, target: Locator, maximumSteps = 40): Promise<void> {
  for (let step = 0; step < maximumSteps; step += 1) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((element) => element === document.activeElement)) {
      return;
    }
  }
}

async function hasVisibleFocus(target: Locator): Promise<boolean> {
  return target.evaluate((element) => {
    const style = getComputedStyle(element);
    const hasOutline = style.outlineStyle !== 'none' && style.outlineWidth !== '0px';
    const hasShadow = style.boxShadow !== 'none';
    return hasOutline || hasShadow;
  });
}

test('links the privacy data request from the site footer', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  const footer = page.getByRole('contentinfo');
  const link = footer.getByRole('link', { name: /privacy/i });

  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', '/privacy/data-request');
});

test('server storage holds no public-user history and the data request responds', async ({
  page,
}) => {
  const tables = await queryRows(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'",
  );
  const columns = await queryRows(
    "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'",
  );
  const forbiddenTableNames = tables
    .map((row) => String(row.table_name))
    .filter((name) => /favourites?|favorites?|preferences?|recommendations?/i.test(name));
  const forbiddenColumns = columns.filter((row) =>
    /favourites?|favorites?|preferences?|recommendations?/i.test(String(row.column_name)),
  );
  expect(forbiddenTableNames).toEqual([]);
  expect(forbiddenColumns).toEqual([]);

  const response = await page.goto('/privacy/data-request');
  expect(response?.status()).toBe(200);
});

test('states that visitor history is browser-local and directs visitors to local clearing controls', async ({
  page,
}) => {
  const response = await page.goto('/privacy/data-request');

  expect(response?.status()).toBe(200);
  const main = page.getByRole('main');
  await expect(main).toBeVisible();
  const text = await main.innerText();
  expect(text).toMatch(/server|Freeflow/i);
  expect(text).toMatch(/(does not|doesn't|never) store/i);
  expect(text).toMatch(/favourites/i);
  expect(text).toMatch(/preferences/i);
  expect(text).toMatch(/recommendation history/i);
  expect(text).toMatch(/browser/i);
  expect(text).toMatch(/clear [^.]{0,24}(site data|browsing data)/i);
  await expect(clearDataControl(page)).toBeVisible();
});

test('clears product browser keys without sending visitor data', async ({ page }) => {
  const response = await page.goto('/privacy/data-request');
  expect(response?.status()).toBe(200);
  await page.evaluate(() => {
    localStorage.setItem('freeflow:favourites', '["synthetic-favourite"]');
    localStorage.setItem('freeflow:preferences', '{"theme":"synthetic-dusk"}');
    localStorage.setItem('freeflow:recommendation-history', '["synthetic-recommendation"]');
    localStorage.setItem('unrelated-app-key', 'keep-me');
  });
  const mutations: string[] = [];
  page.on('request', (request) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())) {
      mutations.push(`${request.method()} ${request.url()}`);
    }
  });

  await clearDataControl(page).click();

  await expect(page.getByRole('status')).toContainText(/clear/i);
  const remaining = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage)));
  expect(remaining['freeflow:favourites']).toBeUndefined();
  expect(remaining['freeflow:preferences']).toBeUndefined();
  expect(remaining['freeflow:recommendation-history']).toBeUndefined();
  expect(remaining['unrelated-app-key']).toBe('keep-me');
  expect(mutations).toEqual([]);
});

test('the privacy data request page has no axe accessibility violations', async ({ page }) => {
  const response = await page.goto('/privacy/data-request');
  expect(response?.status()).toBe(200);

  const results = await new AxeBuilder({ page }).analyze();

  expect(results.violations).toEqual([]);
});

test('the clear my data control is keyboard operable with visible focus', async ({ page }) => {
  const response = await page.goto('/privacy/data-request');
  expect(response?.status()).toBe(200);
  const control = clearDataControl(page);

  await tabUntilFocused(page, control);
  await expect(control).toBeFocused();
  expect(await hasVisibleFocus(control)).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText(/clear/i);
});

test('the privacy data request page fits a 375x667 viewport with 24x24 controls', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const response = await page.goto('/privacy/data-request');
  expect(response?.status()).toBe(200);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  const control = clearDataControl(page);
  await expect(control).toBeVisible();
  const box = await control.boundingBox();
  expect(box).not.toBeNull();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
});
