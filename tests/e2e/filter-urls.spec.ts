import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  BLOCKS_TAG,
  BODY_FOCUS_TAGS,
  CHANNEL_ID,
  DISCIPLINE_TAGS,
  EQUIPMENT_TAGS,
  EXPERIENCE_LEVEL_TAGS,
  HIPS_TAG,
  INTERMEDIATE_TAG,
  PUBLIC_ROUTINE_ORDER,
  SECOND_CHANNEL_ID,
  YOGA_TAG,
} from '../../src/lib/catalog-fixture';

const appOrigin = 'http://127.0.0.1:4173';

const tenToTwentyIds = [
  ...PUBLIC_ROUTINE_ORDER.slice(0, 26),
  'b1000000-0000-4000-8000-000000000600',
  'b1000000-0000-4000-8000-000000001199',
];

const ignoredFeedbackText =
  /ignored|unavailable|not available|no longer available|invalid|removed/i;

const noResultsText = /no routines|no matches|no results|nothing (matched|matches|found)/i;

interface SearchState {
  query?: string;
  body?: string[];
  duration?: string[];
  discipline?: string[];
  level?: string[];
  equipment?: string[];
  channel?: string[];
  cursor?: string;
}

function searchPath(state: SearchState): string {
  const params = new URLSearchParams();
  if (state.query) {
    params.set('q', state.query);
  }
  for (const slug of state.body ?? []) {
    params.append('body', slug);
  }
  for (const id of state.duration ?? []) {
    params.append('duration', id);
  }
  for (const slug of state.discipline ?? []) {
    params.append('discipline', slug);
  }
  for (const slug of state.level ?? []) {
    params.append('level', slug);
  }
  for (const slug of state.equipment ?? []) {
    params.append('equipment', slug);
  }
  for (const id of state.channel ?? []) {
    params.append('channel', id);
  }
  if (state.cursor) {
    params.set('cursor', state.cursor);
  }
  const queryString = params.toString();
  return queryString ? `/?${queryString}` : '/';
}

function searchLandmark(page: Page): Locator {
  return page.getByRole('search');
}

function searchInput(page: Page): Locator {
  return searchLandmark(page).getByLabel(/search routines/i);
}

function filterGroup(page: Page, legend: string): Locator {
  return page.getByRole('group', { name: legend, exact: true });
}

function resultLinks(page: Page): Locator {
  return page.locator('a[href^="/routines/"]');
}

function resultStatus(page: Page): Locator {
  return page
    .locator('[role="status"]')
    .filter({ hasText: /page \d+ of \d+/i })
    .first();
}

function ignoredFeedback(page: Page): Locator {
  return page
    .locator('[role="status"], [role="alert"], [aria-live]')
    .filter({ hasText: ignoredFeedbackText })
    .first();
}

function noResultsFeedback(page: Page): Locator {
  return page
    .locator('p, [role="status"], [role="alert"]')
    .filter({ hasText: noResultsText })
    .filter({ hasText: /filter|search/i })
    .first();
}

function statusPattern(totalCount: number, pageNumber: number, pageCount: number): RegExp {
  const noun = totalCount === 1 ? 'routine' : 'routines';
  return new RegExp(
    `${totalCount}\\s+${noun}[^0-9]*page\\s+${pageNumber}\\s+of\\s+${pageCount}`,
    'i',
  );
}

async function resultHrefs(page: Page): Promise<(string | null)[]> {
  return resultLinks(page).evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('href')),
  );
}

async function expectOrderedResults(page: Page, ids: string[]): Promise<void> {
  await expect(resultLinks(page)).toHaveCount(ids.length);
  expect(await resultHrefs(page)).toEqual(ids.map((id) => `/routines/${id}`));
}

async function expectChecked(locator: Locator): Promise<void> {
  await expect(locator).toHaveCount(1);
  await expect(locator).toBeChecked();
}

async function expectMinimumTarget(locator: Locator, minimum: number): Promise<void> {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(minimum);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(minimum);
}

async function tabUntilFocused(page: Page, target: Locator, maximumSteps = 400): Promise<void> {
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

function facetCheckbox(page: Page, param: string, value: string): Locator {
  return page.locator(`input[name="${param}"][value="${value}"]`);
}

test('all six facets and the keyword combine conjunctively with exact ordered results', async ({
  page,
}) => {
  await page.goto(
    searchPath({
      query: 'hip',
      body: [HIPS_TAG.slug],
      duration: ['10-20'],
      discipline: [YOGA_TAG.slug],
      level: [INTERMEDIATE_TAG.slug],
      equipment: [BLOCKS_TAG.slug],
      channel: [CHANNEL_ID],
    }),
  );

  await expectOrderedResults(page, [
    '10000000-0000-4000-8000-000000000010',
    '10000000-0000-4000-8000-000000000011',
  ]);
  await expect(resultStatus(page)).toContainText(statusPattern(2, 1, 1));
  await expect(searchInput(page)).toHaveValue('hip');
  await expectChecked(facetCheckbox(page, 'body', HIPS_TAG.slug));
  await expectChecked(facetCheckbox(page, 'duration', '10-20'));
  await expectChecked(facetCheckbox(page, 'discipline', YOGA_TAG.slug));
  await expectChecked(facetCheckbox(page, 'level', INTERMEDIATE_TAG.slug));
  await expectChecked(facetCheckbox(page, 'equipment', BLOCKS_TAG.slug));
  await expectChecked(facetCheckbox(page, 'channel', CHANNEL_ID));
});

test('multiple values broaden each facet while separate facets still intersect', async ({
  page,
}) => {
  await page.goto(
    searchPath({
      body: ['lower-body', 'upper-body'],
      duration: ['10-20'],
      discipline: ['mobility', 'yoga'],
      level: ['beginner', 'intermediate'],
      equipment: ['blocks', 'strap'],
      channel: [CHANNEL_ID, SECOND_CHANNEL_ID],
    }),
  );

  await expectOrderedResults(page, [
    '10000000-0000-4000-8000-000000000007',
    '10000000-0000-4000-8000-000000000008',
    '10000000-0000-4000-8000-000000000009',
    '10000000-0000-4000-8000-000000000010',
    '10000000-0000-4000-8000-000000000011',
    '10000000-0000-4000-8000-000000000012',
    '10000000-0000-4000-8000-000000000013',
    '33333333-3333-4333-8333-333333333333',
    '10000000-0000-4000-8000-000000000015',
  ]);
  await expect(resultStatus(page)).toContainText(statusPattern(9, 1, 1));
});

test('a combination requires every facet even when each facet matches other routines', async ({
  page,
}) => {
  await page.goto(
    searchPath({
      query: 'hip',
      body: [HIPS_TAG.slug],
      duration: ['10-20'],
      discipline: ['mobility'],
      level: ['beginner'],
      equipment: [BLOCKS_TAG.slug],
      channel: [CHANNEL_ID],
    }),
  );

  await expectOrderedResults(page, ['10000000-0000-4000-8000-000000000008']);
  await expect(resultStatus(page)).toContainText(statusPattern(1, 1, 1));
});

test('a filtered keyset URL restores the same selections and page in a fresh browser', async ({
  page,
  browser,
}) => {
  const disciplines = DISCIPLINE_TAGS.map((tag) => tag.slug);
  await page.goto(searchPath({ query: 'i', duration: ['10-20'], discipline: disciplines }));
  await expect(resultLinks(page)).toHaveCount(24);
  await expect(resultStatus(page)).toContainText(statusPattern(25, 1, 2));

  const nextPage = page.getByRole('link', { name: /next page/i });
  await expect(nextPage).toBeVisible();
  await Promise.all([page.waitForURL(/[?&]cursor=/), nextPage.click()]);
  const sharedUrl = page.url();
  await expectOrderedResults(page, ['10000000-0000-4000-8000-000000000025']);
  await expect(resultStatus(page)).toContainText(statusPattern(25, 2, 2));

  const freshContext = await browser.newContext();
  const freshPage = await freshContext.newPage();
  try {
    await freshPage.goto(sharedUrl);

    await expect(searchInput(freshPage)).toHaveValue('i');
    await expectChecked(facetCheckbox(freshPage, 'duration', '10-20'));
    for (const tag of BODY_FOCUS_TAGS) {
      await expect(facetCheckbox(freshPage, 'body', tag.slug)).not.toBeChecked();
    }
    for (const tag of DISCIPLINE_TAGS) {
      await expect(facetCheckbox(freshPage, 'discipline', tag.slug)).toBeChecked();
    }
    for (const tag of EXPERIENCE_LEVEL_TAGS) {
      await expect(facetCheckbox(freshPage, 'level', tag.slug)).not.toBeChecked();
    }
    for (const tag of EQUIPMENT_TAGS) {
      await expect(facetCheckbox(freshPage, 'equipment', tag.slug)).not.toBeChecked();
    }
    await expect(filterGroup(freshPage, 'Channel').locator('input:checked')).toHaveCount(0);
    await expect(resultStatus(freshPage)).toContainText(statusPattern(25, 2, 2));
    await expectOrderedResults(freshPage, ['10000000-0000-4000-8000-000000000025']);
  } finally {
    await freshContext.close();
  }
});

test('a filter-only no-match shows a specific message and clears to the full catalog', async ({
  page,
}) => {
  await page.goto(searchPath({ body: [HIPS_TAG.slug], discipline: ['stretching'] }));

  await expect(resultLinks(page)).toHaveCount(0);
  const noResults = noResultsFeedback(page);
  await expect(noResults).toBeVisible();
  await expect(noResults).toContainText(noResultsText);
  await expect(noResults).toContainText(/filter/i);

  const clearFilters = page.getByRole('link', { name: 'Clear filters', exact: true });
  await expect(clearFilters).toHaveCount(1);
  await expect(clearFilters).toHaveAttribute('href', '/');
  await Promise.all([
    page.waitForURL((url) => url.pathname === '/' && url.search === ''),
    clearFilters.click(),
  ]);

  await expect(resultLinks(page)).toHaveCount(24);
  await expect(resultStatus(page)).toContainText(statusPattern(36, 1, 2));
  await expect(page.locator('input[type="checkbox"]:checked')).toHaveCount(0);
});

test('a query and filter no-match keeps the query-preserving clear link and offers a full reset', async ({
  page,
}) => {
  await page.goto(searchPath({ query: 'desk', body: [HIPS_TAG.slug] }));

  await expect(resultLinks(page)).toHaveCount(0);
  const noResults = noResultsFeedback(page);
  await expect(noResults).toBeVisible();
  await expect(noResults).toContainText(noResultsText);

  const clearFilters = page.getByRole('link', { name: 'Clear filters', exact: true });
  await expect(clearFilters).toHaveCount(1);
  await expect(clearFilters).toHaveAttribute('href', '/?q=desk');

  const resetAction = page
    .getByRole('main')
    .locator('a[href="/"]')
    .filter({ hasText: /clear/i })
    .first();
  await expect(resetAction).toBeVisible();
  await Promise.all([
    page.waitForURL((url) => url.pathname === '/' && url.search === ''),
    resetAction.click(),
  ]);

  await expect(resultLinks(page)).toHaveCount(24);
  await expect(resultStatus(page)).toContainText(statusPattern(36, 1, 2));
  await expect(searchInput(page)).toHaveValue('');
  await expect(page.locator('input[type="checkbox"]:checked')).toHaveCount(0);
});

test('obsolete, malformed and wrong-kind values are ignored, announced and not echoed', async ({
  page,
}) => {
  const unknownChannelId = randomUUID();
  await page.goto(
    searchPath({
      body: ['not-a-body-tag'],
      duration: ['10-20', 'not-a-range'],
      discipline: ['hips', 'not-a-discipline'],
      level: [YOGA_TAG.slug, 'not-a-level'],
      equipment: ['not-an-equipment'],
      channel: ['yoga', 'not-a-channel', unknownChannelId],
    }),
  );

  await expectOrderedResults(page, tenToTwentyIds.slice(0, 24));
  await expect(resultStatus(page)).toContainText(statusPattern(28, 1, 2));
  for (const legend of ['Body focus', 'Discipline', 'Experience level', 'Equipment', 'Channel']) {
    await expect(filterGroup(page, legend).locator('input[type="checkbox"]:checked')).toHaveCount(
      0,
    );
  }
  await expect(filterGroup(page, 'Duration').locator('input[type="checkbox"]:checked')).toHaveCount(
    1,
  );
  await expectChecked(facetCheckbox(page, 'duration', '10-20'));

  const nextPage = page.getByRole('link', { name: /next page/i });
  await expect(nextPage).toBeVisible();
  const nextUrl = new URL((await nextPage.getAttribute('href')) ?? '/', appOrigin);
  expect(nextUrl.searchParams.getAll('duration')).toEqual(['10-20']);
  for (const param of ['q', 'body', 'discipline', 'level', 'equipment', 'channel']) {
    expect(nextUrl.searchParams.getAll(param)).toEqual([]);
  }

  const feedback = ignoredFeedback(page);
  await expect(feedback).toBeVisible();
  for (const facet of [
    /body/i,
    /duration/i,
    /discipline/i,
    /experience level|level/i,
    /equipment/i,
    /channel/i,
  ]) {
    await expect(feedback).toContainText(facet);
  }
});

test('a mixed valid and invalid URL returns exactly the valid-filter result set', async ({
  page,
}) => {
  const unknownChannelId = randomUUID();
  await page.goto(
    searchPath({
      query: 'hip',
      body: [HIPS_TAG.slug, 'not-a-body-tag'],
      duration: ['10-20', 'not-a-range'],
      discipline: [YOGA_TAG.slug, 'hips'],
      level: [INTERMEDIATE_TAG.slug, 'not-a-level'],
      equipment: [BLOCKS_TAG.slug, 'not-an-equipment'],
      channel: [CHANNEL_ID, unknownChannelId],
    }),
  );

  await expectOrderedResults(page, [
    '10000000-0000-4000-8000-000000000010',
    '10000000-0000-4000-8000-000000000011',
  ]);
  await expect(resultStatus(page)).toContainText(statusPattern(2, 1, 1));
  await expectChecked(facetCheckbox(page, 'body', HIPS_TAG.slug));
  await expectChecked(facetCheckbox(page, 'duration', '10-20'));
  await expectChecked(facetCheckbox(page, 'discipline', YOGA_TAG.slug));
  await expectChecked(facetCheckbox(page, 'level', INTERMEDIATE_TAG.slug));
  await expectChecked(facetCheckbox(page, 'equipment', BLOCKS_TAG.slug));
  await expectChecked(facetCheckbox(page, 'channel', CHANNEL_ID));

  const feedback = ignoredFeedback(page);
  await expect(feedback).toBeVisible();
  for (const facet of [
    /body/i,
    /duration/i,
    /discipline/i,
    /experience level|level/i,
    /equipment/i,
    /channel/i,
  ]) {
    await expect(feedback).toContainText(facet);
  }
});

test('out-of-facet values never broaden another facet', async ({ page }) => {
  await page.goto(
    searchPath({
      body: [YOGA_TAG.slug],
      duration: ['20-30'],
      discipline: [HIPS_TAG.slug],
      channel: [YOGA_TAG.slug],
    }),
  );

  await expectOrderedResults(page, [
    'b1000000-0000-4000-8000-000000001200',
    'b1000000-0000-4000-8000-000000001799',
  ]);
  await expect(resultStatus(page)).toContainText(statusPattern(2, 1, 1));
  await expect(
    filterGroup(page, 'Body focus').locator('input[type="checkbox"]:checked'),
  ).toHaveCount(0);
  await expect(filterGroup(page, 'Channel').locator('input[type="checkbox"]:checked')).toHaveCount(
    0,
  );

  const feedback = ignoredFeedback(page);
  await expect(feedback).toBeVisible();
  await expect(feedback).toContainText(/body/i);
  await expect(feedback).toContainText(/discipline/i);
  await expect(feedback).toContainText(/channel/i);
});

test('markup inside an invalid URL value is announced without executing', async ({ page }) => {
  const payload = `<script>alert('ignored-${randomUUID()}')</script>`;
  const dialogs: string[] = [];
  page.on('dialog', async (dialog) => {
    dialogs.push(dialog.message());
    await dialog.dismiss();
  });

  await page.goto(searchPath({ body: [payload], duration: ['10-20'] }));

  await expect(resultLinks(page)).toHaveCount(24);
  const feedback = ignoredFeedback(page);
  await expect(feedback).toBeVisible();
  await expect(feedback).toContainText(/body/i);
  const injectedScripts = await page
    .locator('script')
    .evaluateAll(
      (elements, text) => elements.filter((element) => element.textContent === text).length,
      payload,
    );
  expect(injectedScripts).toBe(0);
  expect(dialogs).toEqual([]);
});

test('keyset navigation and browser history preserve every combined filter', async ({ page }) => {
  const disciplines = DISCIPLINE_TAGS.map((tag) => tag.slug);
  const channels = [CHANNEL_ID, SECOND_CHANNEL_ID];
  const firstPageIds = PUBLIC_ROUTINE_ORDER.slice(0, 24);

  const expectActiveSelections = async (target: Page): Promise<void> => {
    await expectChecked(facetCheckbox(target, 'duration', '10-20'));
    for (const tag of DISCIPLINE_TAGS) {
      await expect(facetCheckbox(target, 'discipline', tag.slug)).toBeChecked();
    }
    for (const channelId of channels) {
      await expect(facetCheckbox(target, 'channel', channelId)).toBeChecked();
    }
  };

  await page.goto(searchPath({ duration: ['10-20'], discipline: disciplines, channel: channels }));
  await expectOrderedResults(page, firstPageIds);
  await expect(resultStatus(page)).toContainText(statusPattern(25, 1, 2));
  await expectActiveSelections(page);

  const nextPage = page.getByRole('link', { name: /next page/i });
  await expect(nextPage).toBeVisible();
  const nextUrl = new URL((await nextPage.getAttribute('href')) ?? '/', appOrigin);
  expect(nextUrl.searchParams.getAll('duration')).toEqual(['10-20']);
  expect(nextUrl.searchParams.getAll('discipline').sort()).toEqual([...disciplines].sort());
  expect(nextUrl.searchParams.getAll('channel').sort()).toEqual([...channels].sort());
  expect(nextUrl.searchParams.get('cursor')).not.toBeNull();

  await Promise.all([page.waitForURL(/[?&]cursor=/), nextPage.click()]);
  await expectOrderedResults(page, ['10000000-0000-4000-8000-000000000025']);
  await expect(resultStatus(page)).toContainText(statusPattern(25, 2, 2));
  await expectActiveSelections(page);
  const secondPageHrefs = await resultHrefs(page);
  for (const firstPageHref of firstPageIds.map((id) => `/routines/${id}`)) {
    expect(secondPageHrefs).not.toContain(firstPageHref);
  }

  await page.goBack();
  await expect(page).not.toHaveURL(/[?&]cursor=/);
  await expectOrderedResults(page, firstPageIds);
  await expect(resultStatus(page)).toContainText(statusPattern(25, 1, 2));
  await expectActiveSelections(page);

  await page.goForward();
  await expect(page).toHaveURL(/[?&]cursor=/);
  await expectOrderedResults(page, ['10000000-0000-4000-8000-000000000025']);
  await expect(resultStatus(page)).toContainText(statusPattern(25, 2, 2));
  await expectActiveSelections(page);
});

test.describe('combined filter state on a touch viewport', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 667 } });

  test('keeps selections, ignored feedback and the result status accessible without overflow', async ({
    page,
  }) => {
    await page.goto(
      searchPath({
        query: 'hip',
        body: [HIPS_TAG.slug, 'gone-body'],
        duration: ['10-20'],
        discipline: [YOGA_TAG.slug],
        level: [INTERMEDIATE_TAG.slug],
        equipment: [BLOCKS_TAG.slug],
        channel: [CHANNEL_ID],
      }),
    );

    await expect(resultLinks(page)).toHaveCount(2);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(resultStatus(page)).toContainText(statusPattern(2, 1, 1));

    const feedback = ignoredFeedback(page);
    await expect(feedback).toBeVisible();
    await expect(feedback).toContainText(/body/i);

    const hips = facetCheckbox(page, 'body', HIPS_TAG.slug);
    await expect(hips).toBeChecked();
    const hipsLabel = filterGroup(page, 'Body focus').getByText(HIPS_TAG.name, { exact: true });
    await hipsLabel.tap();
    await expect(hips).not.toBeChecked();
    await hipsLabel.tap();
    await expect(hips).toBeChecked();

    for (const control of [
      hips,
      facetCheckbox(page, 'duration', '10-20'),
      facetCheckbox(page, 'discipline', YOGA_TAG.slug),
      facetCheckbox(page, 'level', INTERMEDIATE_TAG.slug),
      facetCheckbox(page, 'equipment', BLOCKS_TAG.slug),
      facetCheckbox(page, 'channel', CHANNEL_ID),
    ]) {
      await expectMinimumTarget(control, 24);
    }
  });
});

test('the filtered feedback state is keyboard operable and axe clean', async ({ page }) => {
  await page.goto(
    searchPath({
      query: 'hip',
      body: [HIPS_TAG.slug, 'gone-body'],
      duration: ['10-20'],
      discipline: [YOGA_TAG.slug],
      level: [INTERMEDIATE_TAG.slug],
      equipment: [BLOCKS_TAG.slug],
      channel: [CHANNEL_ID],
    }),
  );

  const feedback = ignoredFeedback(page);
  await expect(feedback).toBeVisible();
  await expect(feedback).toContainText(/body/i);

  const hips = facetCheckbox(page, 'body', HIPS_TAG.slug);
  await tabUntilFocused(page, hips);
  await expect(hips).toBeFocused();
  expect(await hasVisibleFocus(hips)).toBe(true);
  await page.keyboard.press('Space');
  await expect(hips).not.toBeChecked();
  await page.keyboard.press('Space');
  await expect(hips).toBeChecked();
  await expect(resultStatus(page)).toContainText(statusPattern(2, 1, 1));

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
