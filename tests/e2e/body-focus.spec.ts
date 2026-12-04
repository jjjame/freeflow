import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  BODY_FOCUS_TAGS,
  FULL_BODY_TAG,
  HAMSTRINGS_TAG,
  HIPS_TAG,
  LOWER_BODY_TAG,
  NECK_TAG,
  PUBLISHED_ROUTINE_ID,
  SHOULDERS_TAG,
  UPPER_BODY_TAG,
} from '../../src/lib/catalog-fixture';

function bodySearchPath(state: { query?: string; body?: string[] }): string {
  const params = new URLSearchParams();
  if (state.query) {
    params.set('q', state.query);
  }
  for (const slug of state.body ?? []) {
    params.append('body', slug);
  }
  const queryString = params.toString();
  return queryString ? `/?${queryString}` : '/';
}

function searchLandmark(page: Page): Locator {
  return page.getByRole('search');
}

function bodyFocusGroup(page: Page): Locator {
  return page.getByRole('group', { name: 'Body focus' });
}

function bodyCheckbox(page: Page, name: string): Locator {
  return bodyFocusGroup(page).getByRole('checkbox', { name, exact: true });
}

function resultLinks(page: Page): Locator {
  return page.locator('a[href^="/routines/"]');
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

function optionListItem(page: Page, name: string): Locator {
  return page.getByRole('listitem').filter({ has: bodyCheckbox(page, name) });
}

function nestedOptionGroup(page: Page, parentName: string, childName: string): Locator {
  const child = bodyCheckbox(page, childName);
  const nestedList = optionListItem(page, parentName).locator('ul, ol').filter({ has: child });
  const labelledGroup = page
    .getByRole('group', { name: parentName, exact: true })
    .filter({ has: child });
  return nestedList.or(labelledGroup).first();
}

async function tabUntilFocused(page: Page, target: Locator, maximumSteps = 80): Promise<void> {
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

test('the single search form exposes body focus checkboxes with labels, values and selected state', async ({
  page,
}) => {
  await page.goto(
    bodySearchPath({ body: [HIPS_TAG.slug, UPPER_BODY_TAG.slug] }),
  );
  await expect(page.getByRole('search')).toHaveCount(1);
  const form = searchLandmark(page).locator('form');
  await expect(form).toHaveAttribute('method', 'get');
  const fieldset = form.locator('fieldset');
  await expect(fieldset).toHaveCount(1);
  await expect(fieldset.locator('legend')).toHaveText('Body focus');
  for (const tag of BODY_FOCUS_TAGS) {
    const checkbox = bodyCheckbox(page, tag.name);
    await expect(checkbox).toHaveAttribute('name', 'body');
    await expect(checkbox).toHaveAttribute('value', tag.slug);
    await expect(checkbox).toBeVisible();
    const label = form.locator('label').filter({ hasText: tag.name });
    await expect(label).toHaveCount(1);
    await expect(label).toBeVisible();
    const selected = tag.slug === HIPS_TAG.slug || tag.slug === UPPER_BODY_TAG.slug;
    if (selected) {
      await expect(checkbox).toBeChecked();
    } else {
      await expect(checkbox).not.toBeChecked();
    }
  }
  await page.reload();
  await expect(bodyCheckbox(page, HIPS_TAG.name)).toBeChecked();
  await expect(bodyCheckbox(page, UPPER_BODY_TAG.name)).toBeChecked();
});

test('the body focus tree gives every parent a nested or labelled descendant group', async ({
  page,
}) => {
  await page.goto('/');
  await expect(nestedOptionGroup(page, LOWER_BODY_TAG.name, HIPS_TAG.name)).toBeVisible();
  await expect(nestedOptionGroup(page, LOWER_BODY_TAG.name, HAMSTRINGS_TAG.name)).toBeVisible();
  await expect(nestedOptionGroup(page, UPPER_BODY_TAG.name, SHOULDERS_TAG.name)).toBeVisible();
  await expect(nestedOptionGroup(page, SHOULDERS_TAG.name, NECK_TAG.name)).toBeVisible();
});

test('selecting a parent body area includes its descendants once each', async ({ page }) => {
  await page.goto(bodySearchPath({ body: [UPPER_BODY_TAG.slug] }));
  const expectedIds = [
    '10000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000004',
    '10000000-0000-4000-8000-000000000013',
    PUBLISHED_ROUTINE_ID,
    '10000000-0000-4000-8000-000000000015',
    '10000000-0000-4000-8000-000000000019',
    '10000000-0000-4000-8000-000000000020',
    '10000000-0000-4000-8000-000000000021',
    '10000000-0000-4000-8000-000000000025',
  ];
  await expect(resultLinks(page)).toHaveCount(9);
  const hrefs = await resultLinks(page).evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('href')),
  );
  expect(hrefs).toEqual(expectedIds.map((id) => `/routines/${id}`));
  await expect(statusRegion(page)).toContainText(statusPattern(9, 1, 1));
});

test('selecting full body matches only the explicitly full-body routine', async ({ page }) => {
  await page.goto(bodySearchPath({ body: [FULL_BODY_TAG.slug] }));
  await expect(resultLinks(page)).toHaveCount(1);
  await expect(resultLinks(page).first()).toHaveAttribute(
    'href',
    '/routines/10000000-0000-4000-8000-000000000017',
  );
  await expect(
    page.locator('a[href="/routines/10000000-0000-4000-8000-000000000025"]'),
  ).toHaveCount(0);
  await expect(
    page.locator('a[href="/routines/10000000-0000-4000-8000-000000000003"]'),
  ).toHaveCount(0);
  await expect(statusRegion(page)).toContainText(statusPattern(1, 1, 1));
});

test('multiple body values broaden the facet while the keyword search still applies', async ({
  page,
}) => {
  await page.goto(
    bodySearchPath({ query: 'morning', body: [HIPS_TAG.slug, FULL_BODY_TAG.slug] }),
  );
  await expect(resultLinks(page)).toHaveCount(1);
  await expect(resultLinks(page).first()).toHaveAttribute(
    'href',
    '/routines/10000000-0000-4000-8000-000000000009',
  );
  await expect(statusRegion(page)).toContainText(statusPattern(1, 1, 1));
});

test('clearing the body facet preserves the active keyword query', async ({ page }) => {
  await page.goto(bodySearchPath({ query: 'desk', body: [HIPS_TAG.slug] }));
  await expect(resultLinks(page)).toHaveCount(0);
  await expect(page.getByText(/no routines found/i)).toBeVisible();
  const clearFilters = page.getByRole('link', { name: /clear filters/i });
  await expect(clearFilters).toBeVisible();
  const clearHref = await clearFilters.getAttribute('href');
  expect(clearHref).not.toBeNull();
  const clearUrl = new URL(clearHref ?? '/', 'http://localhost');
  expect(clearUrl.searchParams.get('q')).toBe('desk');
  expect(clearUrl.searchParams.getAll('body')).toEqual([]);
  await Promise.all([page.waitForURL(/[?&]q=desk/), clearFilters.click()]);
  expect(new URL(page.url()).searchParams.getAll('body')).toEqual([]);
  await expect(resultLinks(page)).toHaveCount(1);
  await expect(resultLinks(page).first()).toHaveAttribute(
    'href',
    '/routines/10000000-0000-4000-8000-000000000006',
  );
  await expect(statusRegion(page)).toContainText(statusPattern(1, 1, 1));
});

test('an unknown body slug is ignored without crashing the page', async ({ page }) => {
  await page.goto(bodySearchPath({ body: ['not-a-body-tag'] }));
  await expect(bodyFocusGroup(page)).toBeVisible();
  for (const tag of BODY_FOCUS_TAGS) {
    await expect(bodyCheckbox(page, tag.name)).not.toBeChecked();
  }
  await expect(resultLinks(page)).toHaveCount(24);
  await expect(statusRegion(page)).toContainText(statusPattern(26, 1, 2));
});

test('pagination keeps every active body value on the next page', async ({ page }) => {
  const bodyValues = [FULL_BODY_TAG.slug, UPPER_BODY_TAG.slug, LOWER_BODY_TAG.slug];
  await page.goto(bodySearchPath({ body: bodyValues }));
  await expect(resultLinks(page)).toHaveCount(24);
  await expect(statusRegion(page)).toContainText(statusPattern(25, 1, 2));
  const nextPage = page.getByRole('link', { name: /next page/i });
  await expect(nextPage).toBeVisible();
  const nextHref = await nextPage.getAttribute('href');
  expect(nextHref).not.toBeNull();
  const nextUrl = new URL(nextHref ?? '/', 'http://localhost');
  expect(nextUrl.searchParams.getAll('body').sort()).toEqual([...bodyValues].sort());
  expect(nextUrl.searchParams.get('q')).toBeNull();
  await Promise.all([page.waitForURL(/[?&]cursor=/), nextPage.click()]);
  expect(new URL(page.url()).searchParams.getAll('body').sort()).toEqual([...bodyValues].sort());
  await expect(resultLinks(page)).toHaveCount(1);
  await expect(resultLinks(page).first()).toHaveAttribute(
    'href',
    '/routines/10000000-0000-4000-8000-000000000026',
  );
  await expect(statusRegion(page)).toContainText(statusPattern(25, 2, 2));
});

test('body focus controls fit the mobile viewport with 24x24 targets', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/');
  await expect(bodyFocusGroup(page)).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  for (const tag of BODY_FOCUS_TAGS) {
    const label = page
      .getByRole('group', { name: 'Body focus' })
      .locator('label')
      .filter({ hasText: tag.name });
    await expect(label).toBeVisible();
    const box = await label.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
  }
});

test('body focus checkboxes are reachable by keyboard, show focus and toggle with Space', async ({
  page,
}) => {
  await page.goto('/');
  for (const tag of BODY_FOCUS_TAGS) {
    const checkbox = bodyCheckbox(page, tag.name);
    await tabUntilFocused(page, checkbox);
    await expect(checkbox).toBeFocused();
  }
  const lowerBody = bodyCheckbox(page, LOWER_BODY_TAG.name);
  await tabUntilFocused(page, lowerBody);
  await expect(lowerBody).toBeFocused();
  expect(await hasVisibleFocus(lowerBody)).toBe(true);
  await expect(lowerBody).not.toBeChecked();
  await page.keyboard.press('Space');
  await expect(lowerBody).toBeChecked();
  await page.keyboard.press('Space');
  await expect(lowerBody).not.toBeChecked();
  await page.keyboard.press('Tab');
  const focused = page.locator(':focus');
  await expect(focused).toHaveAttribute('name', 'body');
  expect(await hasVisibleFocus(focused)).toBe(true);
  await page.keyboard.press('Space');
  await expect(focused).toBeChecked();
});

test('the filtered catalog remains axe clean with body focus selected', async ({ page }) => {
  await page.goto(bodySearchPath({ body: [HIPS_TAG.slug] }));
  await expect(bodyCheckbox(page, HIPS_TAG.name)).toBeChecked();
  await expect(resultLinks(page)).toHaveCount(7);
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
