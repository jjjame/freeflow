import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

const appOrigin = 'http://127.0.0.1:4173';

const durationOptions = [
  { id: 'under-10', label: 'Under 10 min (0:00–9:59)' },
  { id: '10-20', label: '10–20 min (10:00–19:59)' },
  { id: '20-30', label: '20–30 min (20:00–29:59)' },
  { id: '30-45', label: '30–45 min (30:00–44:59)' },
  { id: '45-60', label: '45–60 min (45:00–59:59)' },
  { id: '60-plus', label: '60+ min (60:00 and over)' },
];

const boundary599 = 'b1000000-0000-4000-8000-000000000599';
const boundary600 = 'b1000000-0000-4000-8000-000000000600';
const boundary1199 = 'b1000000-0000-4000-8000-000000001199';
const boundary1200 = 'b1000000-0000-4000-8000-000000001200';
const boundary1799 = 'b1000000-0000-4000-8000-000000001799';
const boundary1800 = 'b1000000-0000-4000-8000-000000001800';
const boundary2699 = 'b1000000-0000-4000-8000-000000002699';
const boundary2700 = 'b1000000-0000-4000-8000-000000002700';
const boundary3599 = 'b1000000-0000-4000-8000-000000003599';
const boundary3600 = 'b1000000-0000-4000-8000-000000003600';

interface ExpectedCard {
  id: string;
  title: string;
  duration: string;
}

const singleRangeCases: Array<[string, ExpectedCard[]]> = [
  [
    'under-10',
    [{ id: boundary599, title: 'Zzz Duration Boundary 0599 Seconds', duration: '9:59' }],
  ],
  [
    '20-30',
    [
      { id: boundary1200, title: 'Zzz Duration Boundary 1200 Seconds', duration: '20:00' },
      { id: boundary1799, title: 'Zzz Duration Boundary 1799 Seconds', duration: '29:59' },
    ],
  ],
  [
    '30-45',
    [
      { id: boundary1800, title: 'Zzz Duration Boundary 1800 Seconds', duration: '30:00' },
      { id: boundary2699, title: 'Zzz Duration Boundary 2699 Seconds', duration: '44:59' },
    ],
  ],
  [
    '45-60',
    [
      { id: boundary2700, title: 'Zzz Duration Boundary 2700 Seconds', duration: '45:00' },
      { id: boundary3599, title: 'Zzz Duration Boundary 3599 Seconds', duration: '59:59' },
    ],
  ],
  [
    '60-plus',
    [{ id: boundary3600, title: 'Zzz Duration Boundary 3600 Seconds', duration: '1:00:00' }],
  ],
];

const boundaryCases: Array<[string, string, string, string]> = [
  ['under-10', '10-20', boundary599, boundary600],
  ['10-20', '20-30', boundary1199, boundary1200],
  ['20-30', '30-45', boundary1799, boundary1800],
  ['30-45', '45-60', boundary2699, boundary2700],
  ['45-60', '60-plus', boundary3599, boundary3600],
];

function durationPath(state: { query?: string; duration?: string[]; cursor?: string }): string {
  const params = new URLSearchParams();
  if (state.query) {
    params.set('q', state.query);
  }
  for (const rangeId of state.duration ?? []) {
    params.append('duration', rangeId);
  }
  if (state.cursor) {
    params.set('cursor', state.cursor);
  }
  const queryString = params.toString();
  return queryString ? `/?${queryString}` : '/';
}

function durationGroup(page: Page): Locator {
  return page.getByRole('group', { name: 'Duration', exact: true });
}

function durationCheckbox(page: Page, label: string): Locator {
  return durationGroup(page).getByRole('checkbox', { name: label, exact: true });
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

async function expectCards(page: Page, expected: ExpectedCard[]): Promise<void> {
  const entries = resultEntries(page);
  await expect(entries).toHaveCount(expected.length);
  for (let index = 0; index < expected.length; index += 1) {
    const entry = entries.nth(index);
    await expect(entry.getByRole('link')).toHaveAttribute(
      'href',
      `/routines/${expected[index].id}`,
    );
    await expect(entry.getByRole('link')).toHaveText(expected[index].title);
    await expect(entry).toContainText(expected[index].duration);
  }
}

async function collectRangeLinks(page: Page, rangeId: string): Promise<string[]> {
  await page.goto(durationPath({ duration: [rangeId] }));
  const hrefs: string[] = [];
  for (;;) {
    const pageHrefs = await resultLinks(page).evaluateAll((elements) =>
      elements.map((element) => element.getAttribute('href')),
    );
    hrefs.push(...pageHrefs.filter((href): href is string => href !== null));
    const nextPage = page.getByRole('link', { name: /next page/i });
    if ((await nextPage.count()) === 0) {
      return hrefs;
    }
    await Promise.all([page.waitForURL(/[?&]cursor=/), nextPage.click()]);
  }
}

async function tabUntilFocused(page: Page, target: Locator, maximumSteps = 400): Promise<void> {
  for (let step = 0; step < maximumSteps; step += 1) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((element) => element === document.activeElement)) {
      return;
    }
  }
}

async function shiftTabUntilFocused(
  page: Page,
  target: Locator,
  maximumSteps = 400,
): Promise<void> {
  for (let step = 0; step < maximumSteps; step += 1) {
    await page.keyboard.press('Shift+Tab');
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

test('the duration group exposes six labelled unchecked choices in table order', async ({
  page,
}) => {
  await page.goto('/');
  const group = durationGroup(page);
  await expect(group).toHaveCount(1);
  await expect(group.locator('legend')).toHaveText('Duration');
  for (const option of durationOptions) {
    const checkbox = durationCheckbox(page, option.label);
    await expect(checkbox).toHaveCount(1);
    await expect(checkbox).toBeVisible();
    await expect(checkbox).toHaveAttribute('name', 'duration');
    await expect(checkbox).toHaveAttribute('value', option.id);
    await expect(checkbox).not.toBeChecked();
    const id = await checkbox.getAttribute('id');
    expect(id).not.toBeNull();
    await expect(group.locator(`label[for="${id}"]`)).toHaveText(option.label);
  }
  const values = await group
    .locator('input[name="duration"]')
    .evaluateAll((elements) => elements.map((element) => element.getAttribute('value')));
  expect(values).toEqual(durationOptions.map((option) => option.id));
});

test('the selected duration choices stay checked after a reload', async ({ page }) => {
  await page.goto(durationPath({ duration: ['10-20', '60-plus'] }));
  await expect(durationCheckbox(page, durationOptions[1].label)).toBeChecked();
  await expect(durationCheckbox(page, durationOptions[5].label)).toBeChecked();
  await expect(durationCheckbox(page, durationOptions[0].label)).not.toBeChecked();
  await page.reload();
  await expect(durationCheckbox(page, durationOptions[1].label)).toBeChecked();
  await expect(durationCheckbox(page, durationOptions[5].label)).toBeChecked();
  await expect(durationCheckbox(page, durationOptions[0].label)).not.toBeChecked();
});

for (const [rangeId, expected] of singleRangeCases) {
  test(`selecting ${rangeId} returns only its routines with exact card labels`, async ({
    page,
  }) => {
    await page.goto(durationPath({ duration: [rangeId] }));
    await expectCards(page, expected);
    await expect(statusRegion(page)).toContainText(statusPattern(expected.length, 1, 1));
    const option = durationOptions.find((candidate) => candidate.id === rangeId);
    expect(option).toBeDefined();
    await expect(durationCheckbox(page, option?.label ?? '')).toBeChecked();
  });
}

test('the 10-20 range includes every existing routine and both of its boundary routines', async ({
  page,
}) => {
  await page.goto(durationPath({ duration: ['10-20'] }));
  await expect(resultLinks(page)).toHaveCount(24);
  await expect(statusRegion(page)).toContainText(statusPattern(28, 1, 2));
  const nextPage = page.getByRole('link', { name: /next page/i });
  await expect(nextPage).toBeVisible();
  const nextHref = await nextPage.getAttribute('href');
  expect(nextHref).not.toBeNull();
  const nextUrl = new URL(nextHref ?? '/', appOrigin);
  expect(nextUrl.searchParams.getAll('duration')).toEqual(['10-20']);
  await Promise.all([page.waitForURL(/[?&]cursor=/), nextPage.click()]);
  const currentUrl = new URL(page.url());
  expect(currentUrl.searchParams.getAll('duration')).toEqual(['10-20']);
  await expect(durationCheckbox(page, durationOptions[1].label)).toBeChecked();
  await expectCards(page, [
    {
      id: '10000000-0000-4000-8000-000000000025',
      title: 'Upper Body Unwind',
      duration: '10:25',
    },
    {
      id: '10000000-0000-4000-8000-000000000026',
      title: 'Wind-Down Stretch',
      duration: '10:26',
    },
    { id: boundary600, title: 'Zzz Duration Boundary 0600 Seconds', duration: '10:00' },
    { id: boundary1199, title: 'Zzz Duration Boundary 1199 Seconds', duration: '19:59' },
  ]);
  await expect(statusRegion(page)).toContainText(statusPattern(28, 2, 2));
});

for (const [previousRangeId, nextRangeId, justBelowId, boundaryId] of boundaryCases) {
  test(`a routine exactly on the ${previousRangeId}/${nextRangeId} boundary appears only in ${nextRangeId}`, async ({
    page,
  }) => {
    const previousHrefs = await collectRangeLinks(page, previousRangeId);
    expect(previousHrefs).toContain(`/routines/${justBelowId}`);
    expect(previousHrefs).not.toContain(`/routines/${boundaryId}`);
    const nextHrefs = await collectRangeLinks(page, nextRangeId);
    expect(nextHrefs).toContain(`/routines/${boundaryId}`);
    expect(nextHrefs).not.toContain(`/routines/${justBelowId}`);
  });
}

test('multiple duration values broaden the facet', async ({ page }) => {
  await page.goto(durationPath({ duration: ['20-30', '45-60'] }));
  await expectCards(page, [
    { id: boundary1200, title: 'Zzz Duration Boundary 1200 Seconds', duration: '20:00' },
    { id: boundary1799, title: 'Zzz Duration Boundary 1799 Seconds', duration: '29:59' },
    { id: boundary2700, title: 'Zzz Duration Boundary 2700 Seconds', duration: '45:00' },
    { id: boundary3599, title: 'Zzz Duration Boundary 3599 Seconds', duration: '59:59' },
  ]);
  await expect(statusRegion(page)).toContainText(statusPattern(4, 1, 1));
});

test('clear filters clears every duration choice and keeps the keyword query', async ({ page }) => {
  await page.goto(durationPath({ query: 'Zzz', duration: ['60-plus'] }));
  await expect(resultLinks(page)).toHaveCount(1);
  const clearFilters = page.getByRole('link', { name: /clear filters/i });
  await expect(clearFilters).toBeVisible();
  const clearHref = await clearFilters.getAttribute('href');
  expect(clearHref).not.toBeNull();
  const clearUrl = new URL(clearHref ?? '/', appOrigin);
  expect(clearUrl.searchParams.get('q')).toBe('Zzz');
  expect(clearUrl.searchParams.getAll('duration')).toEqual([]);
  await Promise.all([
    page.waitForURL(
      (url) => url.searchParams.get('q') === 'Zzz' && !url.searchParams.has('duration'),
    ),
    clearFilters.click(),
  ]);
  for (const option of durationOptions) {
    await expect(durationCheckbox(page, option.label)).not.toBeChecked();
  }
  await expect(page.getByLabel(/search routines/i)).toHaveValue('Zzz');
  await expect(resultLinks(page)).toHaveCount(10);
  await expect(statusRegion(page)).toContainText(statusPattern(10, 1, 1));
});

test('duration checkboxes are operable by keyboard with visible focus', async ({ page }) => {
  await page.goto('/');
  const checkbox = durationCheckbox(page, durationOptions[0].label);
  await expect(checkbox).toHaveCount(1);
  await tabUntilFocused(page, checkbox);
  await expect(checkbox).toBeFocused();
  expect(await hasVisibleFocus(checkbox)).toBe(true);
  await page.keyboard.press('Space');
  await expect(checkbox).toBeChecked();
  const submit = page.getByRole('search').getByRole('button', { name: /search/i });
  await shiftTabUntilFocused(page, submit);
  await expect(submit).toBeFocused();
  expect(await hasVisibleFocus(submit)).toBe(true);
  await Promise.all([
    page.waitForURL((url) => url.searchParams.getAll('duration').includes('under-10')),
    page.keyboard.press('Enter'),
  ]);
  await expect(checkbox).toBeChecked();
  await expect(resultLinks(page)).toHaveCount(1);
  await expect(statusRegion(page)).toContainText(statusPattern(1, 1, 1));
});

test.describe('duration controls on a touch viewport', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 667 } });

  test('expose touch targets and toggle without horizontal overflow', async ({ page }) => {
    await page.goto('/');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    const group = durationGroup(page);
    await expect(group).toBeVisible();
    for (const option of durationOptions) {
      const checkbox = durationCheckbox(page, option.label);
      await expect(checkbox).toBeVisible();
      const checkboxBox = await checkbox.boundingBox();
      expect(checkboxBox).not.toBeNull();
      expect(checkboxBox?.width ?? 0).toBeGreaterThanOrEqual(24);
      expect(checkboxBox?.height ?? 0).toBeGreaterThanOrEqual(24);
      const label = group.getByText(option.label, { exact: true });
      await expect(label).toBeVisible();
      const labelBox = await label.boundingBox();
      expect(labelBox).not.toBeNull();
      expect(labelBox?.width ?? 0).toBeGreaterThanOrEqual(24);
      expect(labelBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    await group.getByText(durationOptions[0].label, { exact: true }).tap();
    await expect(durationCheckbox(page, durationOptions[0].label)).toBeChecked();
  });
});

test('the catalog filtered by duration has no axe accessibility violations', async ({ page }) => {
  await page.goto(durationPath({ duration: ['30-45'] }));
  await expect(durationCheckbox(page, durationOptions[3].label)).toBeChecked();
  await expect(resultLinks(page)).toHaveCount(2);
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
