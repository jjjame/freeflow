import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  DRAFT_ROUTINE_CHANNEL,
  DRAFT_ROUTINE_ID,
  DRAFT_ROUTINE_TITLE,
  PUBLISHED_ROUTINE_ID,
  PUBLISHED_ROUTINE_TITLE,
  PUBLIC_ROUTINE_ORDER,
  SECOND_ROUTINE_CHANNEL,
  UNAVAILABLE_ROUTINE_ID,
  UNAVAILABLE_ROUTINE_TITLE,
  UNPUBLISHED_ROUTINE_ID,
  UNPUBLISHED_ROUTINE_TITLE,
} from '../../src/lib/catalog-fixture';

function searchPath(query: string): string {
  return `/?q=${encodeURIComponent(query)}`;
}

function resultLinks(page: Page): Locator {
  return page.locator('a[href^="/routines/"]');
}

function resultEntries(page: Page): Locator {
  return page
    .getByRole('main')
    .getByRole('listitem')
    .filter({ has: page.locator('a[href^="/routines/"]') });
}

function searchLandmark(page: Page): Locator {
  return page.getByRole('search');
}

function searchInput(page: Page): Locator {
  return searchLandmark(page).getByLabel(/search routines/i);
}

function searchButton(page: Page): Locator {
  return searchLandmark(page).getByRole('button', { name: /search/i });
}

function statusRegion(page: Page): Locator {
  return page.locator('[role="status"], [aria-live="polite"]').first();
}

function statusPattern(totalCount: number, pageNumber: number, pageCount: number): RegExp {
  const noun = totalCount === 1 ? 'routine' : 'routines';
  return new RegExp(
    `${totalCount}\\s+${noun}[^0-9]*page\\s+${pageNumber}\\s+of\\s+${pageCount}`,
    'i',
  );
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

test('first keyset page lists 24 routines and reaches the remainder through the next link', async ({
  page,
}) => {
  await page.goto('/');
  const firstPageLinks = resultLinks(page);
  await expect(firstPageLinks).toHaveCount(24);
  const firstHrefs = await firstPageLinks.evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('href')),
  );
  expect(firstHrefs).toEqual(PUBLIC_ROUTINE_ORDER.slice(0, 24).map((id) => `/routines/${id}`));
  await expect(statusRegion(page)).toContainText(statusPattern(36, 1, 2));
  const nextPage = page.getByRole('link', { name: /next page/i });
  await Promise.all([page.waitForURL(/[?&]cursor=/), nextPage.click()]);
  expect(new URL(page.url()).searchParams.get('cursor')).not.toBeNull();
  const secondPageLinks = resultLinks(page);
  await expect(secondPageLinks).toHaveCount(12);
  const secondHrefs = await secondPageLinks.evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('href')),
  );
  expect(secondHrefs).toEqual(PUBLIC_ROUTINE_ORDER.slice(24).map((id) => `/routines/${id}`));
  await expect(statusRegion(page)).toContainText(statusPattern(36, 2, 2));
  const allHrefs = [...firstHrefs, ...secondHrefs];
  expect(new Set(allHrefs).size).toBe(36);
  expect(allHrefs).toEqual(PUBLIC_ROUTINE_ORDER.map((id) => `/routines/${id}`));
});

test('repeated requests keep the same result ordering', async ({ page }) => {
  await page.goto('/');
  await expect(resultLinks(page)).toHaveCount(24);
  const firstOrder = await resultLinks(page).evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('href')),
  );
  await page.reload();
  await expect(resultLinks(page)).toHaveCount(24);
  const secondOrder = await resultLinks(page).evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('href')),
  );
  expect(secondOrder).toEqual(firstOrder);
});

test('search matches a title case-insensitively after trimming', async ({ page }) => {
  await page.goto('/');
  await searchInput(page).fill('  mOrNiNg MoBiLiTy  ');
  await Promise.all([page.waitForURL(/[?&]q=/), searchButton(page).click()]);
  await expect(resultLinks(page)).toHaveCount(1);
  await expect(resultLinks(page).first()).toHaveAttribute(
    'href',
    `/routines/${PUBLISHED_ROUTINE_ID}`,
  );
  await expect(resultLinks(page).first()).toContainText(PUBLISHED_ROUTINE_TITLE);
  await expect(statusRegion(page)).toContainText(statusPattern(1, 1, 1));
});

test('search matches a channel display name case-insensitively', async ({ page }) => {
  await page.goto(searchPath('MOBILITY lab'));
  const entries = resultEntries(page);
  await expect(entries).toHaveCount(12);
  for (const entry of await entries.all()) {
    await expect(entry).toContainText(SECOND_ROUTINE_CHANNEL);
  }
  await expect(page.getByText(PUBLISHED_ROUTINE_TITLE)).toHaveCount(0);
  await expect(statusRegion(page)).toContainText(statusPattern(12, 1, 1));
});

test('empty and whitespace-only queries return every eligible routine', async ({ page }) => {
  await page.goto(searchPath('   '));
  await expect(resultLinks(page)).toHaveCount(24);
  await expect(statusRegion(page)).toContainText(statusPattern(36, 1, 2));
});

test('no matches show a no-results message and a clear-search action', async ({ page }) => {
  await page.goto(searchPath('zzzz-no-match'));
  await expect(resultLinks(page)).toHaveCount(0);
  await expect(page.getByText(/no routines found/i)).toBeVisible();
  const clearSearch = page.getByRole('link', { name: /clear search/i });
  await expect(clearSearch).toBeVisible();
  await expect(clearSearch).toHaveAttribute('href', '/');
  await clearSearch.click();
  await expect(resultLinks(page)).toHaveCount(24);
  await expect(statusRegion(page)).toContainText(statusPattern(36, 1, 2));
});

test('rejects a query over 200 characters before searching', async ({ page }) => {
  await page.goto(searchPath('a'.repeat(201)));
  const alert = page.getByRole('alert');
  await expect(alert).toBeVisible();
  await expect(alert).toContainText(/200 characters/i);
  await expect(resultLinks(page)).toHaveCount(0);
});

test('accepts a query at the 200-character limit', async ({ page }) => {
  await page.goto(searchPath('a'.repeat(200)));
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText(/no routines found/i)).toBeVisible();
  await expect(resultLinks(page)).toHaveCount(0);
});

const literalQueryCases = [
  {
    query: '%',
    title: 'Aerial Stretch 100%',
    id: '10000000-0000-4000-8000-000000000001',
  },
  {
    query: '_',
    title: 'Balance Flow_',
    id: '10000000-0000-4000-8000-000000000002',
  },
  {
    query: '\\',
    title: 'Chair Mobility\\',
    id: '10000000-0000-4000-8000-000000000004',
  },
];

for (const literalQueryCase of literalQueryCases) {
  test(`treats ${JSON.stringify(literalQueryCase.query)} as a literal character`, async ({
    page,
  }) => {
    await page.goto(searchPath(literalQueryCase.query));
    await expect(resultLinks(page)).toHaveCount(1);
    await expect(resultLinks(page).first()).toHaveAttribute(
      'href',
      `/routines/${literalQueryCase.id}`,
    );
    await expect(resultLinks(page).first()).toContainText(literalQueryCase.title);
  });
}

test('treats SQL-like input as literal text', async ({ page }) => {
  await page.goto(searchPath("' OR 1=1 --"));
  await expect(resultLinks(page)).toHaveCount(0);
  await expect(page.getByText(/no routines found/i)).toBeVisible();
});

test('renders markup as inert encoded text without executing it', async ({ page }) => {
  const payload = '<script>alert(1)</script>';
  const dialogs: string[] = [];
  page.on('dialog', async (dialog) => {
    dialogs.push(dialog.message());
    await dialog.dismiss();
  });
  await page.goto(searchPath(payload));
  await expect(resultLinks(page)).toHaveCount(0);
  await expect(searchInput(page)).toHaveValue(payload);
  const injectedScripts = await page
    .locator('script')
    .evaluateAll(
      (elements) => elements.filter((element) => element.textContent === 'alert(1)').length,
    );
  expect(injectedScripts).toBe(0);
  expect(dialogs).toEqual([]);
});

test('excludes a source-unavailable routine from title matches', async ({ page }) => {
  await page.goto(searchPath('morning'));
  await expect(resultLinks(page)).toHaveCount(2);
  await expect(page.locator(`a[href="/routines/${UNAVAILABLE_ROUTINE_ID}"]`)).toHaveCount(0);
  await expect(page.getByText(UNAVAILABLE_ROUTINE_TITLE)).toHaveCount(0);
});

test('excludes an unpublished routine from title matches', async ({ page }) => {
  await page.goto(searchPath('evening'));
  await expect(resultLinks(page)).toHaveCount(1);
  await expect(resultLinks(page).first()).toContainText('Evening Unwind');
  await expect(page.locator(`a[href="/routines/${UNPUBLISHED_ROUTINE_ID}"]`)).toHaveCount(0);
  await expect(page.getByText(UNPUBLISHED_ROUTINE_TITLE)).toHaveCount(0);
  await expect(statusRegion(page)).toContainText(statusPattern(1, 1, 1));
});

test('excludes a draft routine from channel matches', async ({ page }) => {
  await page.goto(searchPath('draft'));
  await expect(resultLinks(page)).toHaveCount(0);
  await expect(page.locator(`a[href="/routines/${DRAFT_ROUTINE_ID}"]`)).toHaveCount(0);
  await expect(page.getByText(DRAFT_ROUTINE_TITLE)).toHaveCount(0);
  await expect(page.getByText(DRAFT_ROUTINE_CHANNEL)).toHaveCount(0);
});

test('search form and results expose accessible names, live status and landmarks', async ({
  page,
}) => {
  await page.goto('/');
  const search = searchLandmark(page);
  await expect(search).toBeVisible();
  const searchIsForm = await search.evaluate((element) => element.tagName === 'FORM');
  const searchForm = searchIsForm ? search : search.locator('form');
  await expect(searchForm).toHaveAttribute('method', 'get');
  const label = searchForm.locator('label').filter({ hasText: /search routines/i });
  await expect(label).toHaveCount(1);
  await expect(label).toBeVisible();
  const input = searchInput(page);
  await expect(input).toBeVisible();
  expect(await input.getAttribute('name')).toBe('q');
  await expect(searchButton(page)).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: /search results/i })).toBeVisible();
  await expect(statusRegion(page)).toBeVisible();
  await expect(statusRegion(page)).toContainText(statusPattern(36, 1, 2));
});

test('search form is operable by keyboard with visible focus', async ({ page }) => {
  await page.goto('/');
  const input = searchInput(page);
  await tabUntilFocused(page, input);
  await expect(input).toBeFocused();
  expect(await hasVisibleFocus(input)).toBe(true);
  await page.keyboard.type('quick full body');
  const submit = searchButton(page);
  await tabUntilFocused(page, submit);
  await expect(submit).toBeFocused();
  expect(await hasVisibleFocus(submit)).toBe(true);
  await Promise.all([page.waitForURL(/[?&]q=/), page.keyboard.press('Enter')]);
  await expect(resultLinks(page)).toHaveCount(1);
  await expect(resultLinks(page).first()).toContainText('Quick Full Body');
});

test('pagination is operable by keyboard with visible focus', async ({ page }) => {
  await page.goto('/');
  const nextPage = page.getByRole('link', { name: /next page/i });
  await tabUntilFocused(page, nextPage, 160);
  await expect(nextPage).toBeFocused();
  expect(await hasVisibleFocus(nextPage)).toBe(true);
  await Promise.all([page.waitForURL(/[?&]cursor=/), page.keyboard.press('Enter')]);
  await expect(resultLinks(page)).toHaveCount(12);
});

test('search submit and pagination meet the 24x24 touch target on a mobile viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/');
  const submit = searchButton(page);
  const nextPage = page.getByRole('link', { name: /next page/i });
  await expect(submit).toBeVisible();
  await expect(nextPage).toBeVisible();
  for (const control of [submit, nextPage]) {
    const box = await control.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
  }
  await nextPage.click();
  await expect(resultLinks(page)).toHaveCount(12);
});

test('search results and paginated results have no axe accessibility violations', async ({
  page,
}) => {
  await page.goto('/');
  await expect(resultLinks(page)).toHaveCount(24);
  const firstPageResults = await new AxeBuilder({ page }).analyze();
  expect(firstPageResults.violations).toEqual([]);
  await page.getByRole('link', { name: /next page/i }).click();
  await expect(resultLinks(page)).toHaveCount(12);
  const secondPageResults = await new AxeBuilder({ page }).analyze();
  expect(secondPageResults.violations).toEqual([]);
});
