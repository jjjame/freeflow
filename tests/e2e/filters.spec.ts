import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import pg from 'pg';
import {
  BLOCKS_TAG,
  BODY_FOCUS_TAGS,
  CHANNEL_ID,
  COMBINATION_TAG,
  DISCIPLINE_ROUTINE_IDS,
  DISCIPLINE_TAGS,
  DRAFT_CHANNEL_ID,
  DRAFT_ROUTINE_CHANNEL,
  EQUIPMENT_TAGS,
  EXPERIENCE_LEVEL_TAGS,
  INTERMEDIATE_TAG,
  NON_PUBLIC_ROUTINES,
  PUBLIC_ROUTINE_ORDER,
  PUBLISHED_ROUTINE_CHANNEL,
  SECOND_CHANNEL_ID,
  SECOND_ROUTINE_CHANNEL,
  UNAVAILABLE_CHANNEL_ID,
  UNAVAILABLE_ROUTINE_CHANNEL,
  UNSPECIFIED_FACET_ROUTINE_ID,
  YOGA_TAG,
  type CatalogFixtureTag,
} from '../../src/lib/catalog-fixture';
import { createTag } from '../../src/lib/server/taxonomy';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const seededAdmin = { email: 'admin@freeflow.test', password: 'freeflow-test-admin-password' };
const appOrigin = 'http://127.0.0.1:4173';
const secondPageRoutineId = '10000000-0000-4000-8000-000000000025';

interface FacetGroup {
  legend: string;
  param: string;
  tags: CatalogFixtureTag[];
}

const TAG_FACET_GROUPS: FacetGroup[] = [
  { legend: 'Discipline', param: 'discipline', tags: DISCIPLINE_TAGS },
  { legend: 'Experience level', param: 'level', tags: EXPERIENCE_LEVEL_TAGS },
  { legend: 'Equipment', param: 'equipment', tags: EQUIPMENT_TAGS },
];

const CHANNEL_OPTIONS = [
  { id: CHANNEL_ID, displayName: PUBLISHED_ROUTINE_CHANNEL },
  { id: SECOND_CHANNEL_ID, displayName: SECOND_ROUTINE_CHANNEL },
];

let seededAdminIdPromise: Promise<string> | undefined;

function searchPath(state: {
  query?: string;
  body?: string[];
  discipline?: string[];
  level?: string[];
  equipment?: string[];
  channel?: string[];
  cursor?: string;
}): string {
  const params = new URLSearchParams();
  if (state.query) {
    params.set('q', state.query);
  }
  for (const slug of state.body ?? []) {
    params.append('body', slug);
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
  for (const channelId of state.channel ?? []) {
    params.append('channel', channelId);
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

function filterGroup(page: Page, legend: string): Locator {
  return page.getByRole('group', { name: legend, exact: true });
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

function orderedIds(ids: string[]): string[] {
  const selected = new Set(ids);
  return PUBLIC_ROUTINE_ORDER.filter((id) => selected.has(id));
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

test('the public catalog renders labelled facet groups with checked state after reload', async ({
  page,
}) => {
  const selectedValues: Record<string, string> = {
    discipline: YOGA_TAG.slug,
    level: INTERMEDIATE_TAG.slug,
    equipment: BLOCKS_TAG.slug,
    channel: CHANNEL_ID,
  };
  await page.goto(
    searchPath({
      discipline: [selectedValues.discipline],
      level: [selectedValues.level],
      equipment: [selectedValues.equipment],
      channel: [selectedValues.channel],
    }),
  );
  await expect(searchLandmark(page)).toHaveCount(1);
  const form = searchLandmark(page).locator('form');
  await expect(form).toHaveAttribute('method', 'get');
  await expect(form).toHaveAttribute('action', '/');
  expect(await form.locator('legend').allTextContents()).toEqual([
    'Body focus',
    'Discipline',
    'Experience level',
    'Equipment',
    'Channel',
  ]);

  for (const facet of TAG_FACET_GROUPS) {
    const group = filterGroup(page, facet.legend);
    await expect(group).toHaveCount(1);
    await expect(group.locator('legend')).toHaveText(facet.legend);
    for (const tag of facet.tags) {
      const checkbox = group.getByRole('checkbox', { name: tag.name, exact: true });
      await expect(checkbox).toBeVisible();
      await expect(checkbox).toHaveAttribute('name', facet.param);
      await expect(checkbox).toHaveAttribute('value', tag.slug);
      const id = await checkbox.getAttribute('id');
      expect(id).not.toBeNull();
      await expect(group.locator(`label[for="${id}"]`)).toHaveText(tag.name);
      if (tag.slug === selectedValues[facet.param]) {
        await expect(checkbox).toBeChecked();
      } else {
        await expect(checkbox).not.toBeChecked();
      }
    }
  }

  const channelGroup = filterGroup(page, 'Channel');
  await expect(channelGroup).toHaveCount(1);
  await expect(channelGroup.locator('legend')).toHaveText('Channel');
  for (const option of CHANNEL_OPTIONS) {
    const checkbox = channelGroup.getByRole('checkbox', {
      name: option.displayName,
      exact: true,
    });
    await expect(checkbox).toBeVisible();
    await expect(checkbox).toHaveAttribute('name', 'channel');
    await expect(checkbox).toHaveAttribute('value', option.id);
    const id = await checkbox.getAttribute('id');
    expect(id).not.toBeNull();
    await expect(channelGroup.locator(`label[for="${id}"]`)).toHaveText(option.displayName);
    if (option.id === selectedValues.channel) {
      await expect(checkbox).toBeChecked();
    } else {
      await expect(checkbox).not.toBeChecked();
    }
  }

  await page.reload();
  for (const facet of TAG_FACET_GROUPS) {
    const tag = facet.tags.find((candidate) => candidate.slug === selectedValues[facet.param]);
    if (tag) {
      await expect(
        filterGroup(page, facet.legend).getByRole('checkbox', {
          name: tag.name,
          exact: true,
        }),
      ).toBeChecked();
    }
  }
  await expect(
    filterGroup(page, 'Channel').getByRole('checkbox', {
      name: PUBLISHED_ROUTINE_CHANNEL,
      exact: true,
    }),
  ).toBeChecked();
});

for (const tag of DISCIPLINE_TAGS) {
  test(`selecting the discipline ${tag.name} returns only its routines`, async ({ page }) => {
    await page.goto(searchPath({ discipline: [tag.slug] }));
    const expectedIds = orderedIds(DISCIPLINE_ROUTINE_IDS[tag.slug]);
    await expect(resultLinks(page)).toHaveCount(expectedIds.length);
    const hrefs = await resultLinks(page).evaluateAll((elements) =>
      elements.map((element) => element.getAttribute('href')),
    );
    expect(hrefs).toEqual(expectedIds.map((id) => `/routines/${id}`));
    await expect(statusRegion(page)).toContainText(statusPattern(expectedIds.length, 1, 1));
    await expect(
      filterGroup(page, 'Discipline').getByRole('checkbox', {
        name: tag.name,
        exact: true,
      }),
    ).toBeChecked();
  });
}

test('multiple discipline values broaden the facet', async ({ page }) => {
  await page.goto(
    searchPath({ discipline: [YOGA_TAG.slug, COMBINATION_TAG.slug] }),
  );
  const expectedIds = orderedIds([
    ...DISCIPLINE_ROUTINE_IDS[YOGA_TAG.slug],
    ...DISCIPLINE_ROUTINE_IDS[COMBINATION_TAG.slug],
  ]);
  await expect(resultLinks(page)).toHaveCount(11);
  const hrefs = await resultLinks(page).evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('href')),
  );
  expect(hrefs).toEqual(expectedIds.map((id) => `/routines/${id}`));
  await expect(statusRegion(page)).toContainText(statusPattern(11, 1, 1));
});

test('discipline, experience level and equipment selections combine as requirements', async ({
  page,
}) => {
  await page.goto(
    searchPath({
      discipline: [YOGA_TAG.slug],
      level: [INTERMEDIATE_TAG.slug],
      equipment: [BLOCKS_TAG.slug],
    }),
  );
  const expectedIds = [
    '10000000-0000-4000-8000-000000000010',
    '10000000-0000-4000-8000-000000000011',
    '10000000-0000-4000-8000-000000000012',
    '10000000-0000-4000-8000-000000000013',
  ];
  await expect(resultLinks(page)).toHaveCount(4);
  const hrefs = await resultLinks(page).evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('href')),
  );
  expect(hrefs).toEqual(expectedIds.map((id) => `/routines/${id}`));
  await expect(statusRegion(page)).toContainText(statusPattern(4, 1, 1));
});

test('facet selections combine with the keyword query', async ({ page }) => {
  await page.goto(
    searchPath({
      query: 'stretch',
      discipline: [YOGA_TAG.slug],
      level: [INTERMEDIATE_TAG.slug],
      equipment: [BLOCKS_TAG.slug],
    }),
  );
  await expect(resultLinks(page)).toHaveCount(1);
  await expect(resultLinks(page).first()).toHaveAttribute(
    'href',
    '/routines/10000000-0000-4000-8000-000000000013',
  );
  await expect(statusRegion(page)).toContainText(statusPattern(1, 1, 1));
});

test('a channel selection combines with a discipline selection', async ({ page }) => {
  await page.goto(
    searchPath({
      channel: [SECOND_CHANNEL_ID],
      discipline: [YOGA_TAG.slug],
    }),
  );
  await expect(resultLinks(page)).toHaveCount(1);
  await expect(resultLinks(page).first()).toHaveAttribute(
    'href',
    '/routines/10000000-0000-4000-8000-000000000015',
  );
  await expect(statusRegion(page)).toContainText(statusPattern(1, 1, 1));
});

test('a routine with no discipline is excluded while the facet is active and eligible when cleared', async ({
  page,
}) => {
  const query = 'Wind-Down Stretch';
  await page.goto(searchPath({ query, discipline: [YOGA_TAG.slug] }));
  await expect(resultLinks(page)).toHaveCount(0);
  await expect(page.getByText(/no routines found/i)).toBeVisible();
  const clearFilters = page.getByRole('link', { name: /clear filters/i });
  await expect(clearFilters).toBeVisible();
  const clearHref = await clearFilters.getAttribute('href');
  expect(clearHref).not.toBeNull();
  const clearUrl = new URL(clearHref ?? '/', appOrigin);
  expect(clearUrl.searchParams.get('q')).toBe(query);
  expect(clearUrl.searchParams.getAll('discipline')).toEqual([]);
  await Promise.all([
    page.waitForURL(
      (url) =>
        url.searchParams.get('q') === query &&
        url.searchParams.getAll('discipline').length === 0,
    ),
    clearFilters.click(),
  ]);
  await expect(resultLinks(page)).toHaveCount(1);
  await expect(resultLinks(page).first()).toHaveAttribute(
    'href',
    `/routines/${UNSPECIFIED_FACET_ROUTINE_ID}`,
  );
  await expect(statusRegion(page)).toContainText(statusPattern(1, 1, 1));
});

test('clearing filters keeps the keyword query and clears every facet', async ({ page }) => {
  await page.goto(
    searchPath({
      query: 'morning',
      body: ['hips'],
      discipline: [YOGA_TAG.slug],
      level: [INTERMEDIATE_TAG.slug],
      equipment: [BLOCKS_TAG.slug],
      channel: [CHANNEL_ID],
    }),
  );
  for (const facet of TAG_FACET_GROUPS) {
    await expect(filterGroup(page, facet.legend)).toBeVisible();
  }
  await expect(filterGroup(page, 'Channel')).toBeVisible();
  await expect(filterGroup(page, 'Body focus')).toBeVisible();
  await expect(
    filterGroup(page, 'Discipline').getByRole('checkbox', {
      name: YOGA_TAG.name,
      exact: true,
    }),
  ).toBeChecked();
  const clearFilters = page.getByRole('link', { name: /clear filters/i });
  await expect(clearFilters).toBeVisible();
  const clearHref = await clearFilters.getAttribute('href');
  expect(clearHref).not.toBeNull();
  const clearUrl = new URL(clearHref ?? '/', appOrigin);
  expect(clearUrl.searchParams.get('q')).toBe('morning');
  expect(clearUrl.searchParams.getAll('body')).toEqual([]);
  expect(clearUrl.searchParams.getAll('discipline')).toEqual([]);
  expect(clearUrl.searchParams.getAll('level')).toEqual([]);
  expect(clearUrl.searchParams.getAll('equipment')).toEqual([]);
  expect(clearUrl.searchParams.getAll('channel')).toEqual([]);
  await Promise.all([
    page.waitForURL(
      (url) => url.searchParams.get('q') === 'morning' && !url.searchParams.has('body'),
    ),
    clearFilters.click(),
  ]);
  for (const tag of BODY_FOCUS_TAGS) {
    await expect(
      filterGroup(page, 'Body focus').getByRole('checkbox', {
        name: tag.name,
        exact: true,
      }),
    ).not.toBeChecked();
  }
  for (const facet of TAG_FACET_GROUPS) {
    for (const tag of facet.tags) {
      await expect(
        filterGroup(page, facet.legend).getByRole('checkbox', {
          name: tag.name,
          exact: true,
        }),
      ).not.toBeChecked();
    }
  }
  for (const option of CHANNEL_OPTIONS) {
    await expect(
      filterGroup(page, 'Channel').getByRole('checkbox', {
        name: option.displayName,
        exact: true,
      }),
    ).not.toBeChecked();
  }
  await expect(resultLinks(page)).toHaveCount(2);
  await expect(statusRegion(page)).toContainText(statusPattern(2, 1, 1));
});

test('pagination keeps every active facet on the next page', async ({ page }) => {
  const disciplines = DISCIPLINE_TAGS.map((tag) => tag.slug);
  const levels = EXPERIENCE_LEVEL_TAGS.map((tag) => tag.slug);
  const equipment = EQUIPMENT_TAGS.map((tag) => tag.slug);
  const channels = [CHANNEL_ID, SECOND_CHANNEL_ID];
  await page.goto(searchPath({ discipline: disciplines, level: levels, equipment, channel: channels }));
  await expect(resultLinks(page)).toHaveCount(24);
  await expect(statusRegion(page)).toContainText(statusPattern(25, 1, 2));
  const nextPage = page.getByRole('link', { name: /next page/i });
  await expect(nextPage).toBeVisible();
  const nextHref = await nextPage.getAttribute('href');
  expect(nextHref).not.toBeNull();
  const nextUrl = new URL(nextHref ?? '/', appOrigin);
  expect(nextUrl.searchParams.getAll('discipline').sort()).toEqual([...disciplines].sort());
  expect(nextUrl.searchParams.getAll('level').sort()).toEqual([...levels].sort());
  expect(nextUrl.searchParams.getAll('equipment').sort()).toEqual([...equipment].sort());
  expect(nextUrl.searchParams.getAll('channel').sort()).toEqual([...channels].sort());
  expect(nextUrl.searchParams.get('q')).toBeNull();
  await Promise.all([page.waitForURL(/[?&]cursor=/), nextPage.click()]);
  const currentUrl = new URL(page.url());
  expect(currentUrl.searchParams.getAll('discipline').sort()).toEqual([...disciplines].sort());
  expect(currentUrl.searchParams.getAll('level').sort()).toEqual([...levels].sort());
  expect(currentUrl.searchParams.getAll('equipment').sort()).toEqual([...equipment].sort());
  expect(currentUrl.searchParams.getAll('channel').sort()).toEqual([...channels].sort());
  await expect(resultLinks(page)).toHaveCount(1);
  await expect(resultLinks(page).first()).toHaveAttribute(
    'href',
    `/routines/${secondPageRoutineId}`,
  );
  await expect(statusRegion(page)).toContainText(statusPattern(25, 2, 2));
});

test('facet checkboxes and the submit action are operable by keyboard with visible focus', async ({
  page,
}) => {
  await page.goto('/');
  await expect(filterGroup(page, 'Discipline')).toHaveCount(1);
  const checkbox = filterGroup(page, 'Discipline').getByRole('checkbox', {
    name: YOGA_TAG.name,
    exact: true,
  });
  await tabUntilFocused(page, checkbox);
  await expect(checkbox).toBeFocused();
  expect(await hasVisibleFocus(checkbox)).toBe(true);
  await page.keyboard.press('Space');
  await expect(checkbox).toBeChecked();
  const submit = searchLandmark(page).getByRole('button', { name: /search/i });
  await shiftTabUntilFocused(page, submit);
  await expect(submit).toBeFocused();
  expect(await hasVisibleFocus(submit)).toBe(true);
  await Promise.all([
    page.waitForURL((url) => url.searchParams.getAll('discipline').includes(YOGA_TAG.slug)),
    page.keyboard.press('Enter'),
  ]);
  await expect(checkbox).toBeChecked();
  await expect(resultLinks(page)).toHaveCount(6);
  await expect(statusRegion(page)).toContainText(statusPattern(6, 1, 1));
});

test.describe('facet controls on a touch viewport', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 667 } });

  test('expose 24px targets and toggle by touch without horizontal overflow', async ({ page }) => {
    await page.goto('/');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    for (const facet of TAG_FACET_GROUPS) {
      const group = filterGroup(page, facet.legend);
      await expect(group).toBeVisible();
      for (const tag of facet.tags) {
        const checkbox = group.getByRole('checkbox', { name: tag.name, exact: true });
        await expect(checkbox).toBeVisible();
        const checkboxBox = await checkbox.boundingBox();
        expect(checkboxBox).not.toBeNull();
        expect(checkboxBox?.width ?? 0).toBeGreaterThanOrEqual(24);
        expect(checkboxBox?.height ?? 0).toBeGreaterThanOrEqual(24);
        const label = group.getByText(tag.name, { exact: true });
        await expect(label).toBeVisible();
        const labelBox = await label.boundingBox();
        expect(labelBox).not.toBeNull();
        expect(labelBox?.width ?? 0).toBeGreaterThanOrEqual(24);
        expect(labelBox?.height ?? 0).toBeGreaterThanOrEqual(24);
      }
    }
    const channelGroup = filterGroup(page, 'Channel');
    await expect(channelGroup).toBeVisible();
    for (const option of CHANNEL_OPTIONS) {
      const label = channelGroup.getByText(option.displayName, { exact: true });
      await expect(label).toBeVisible();
      const box = await label.boundingBox();
      expect(box).not.toBeNull();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
    }
    const yogaCheckbox = filterGroup(page, 'Discipline').getByRole('checkbox', {
      name: YOGA_TAG.name,
      exact: true,
    });
    await filterGroup(page, 'Discipline').getByText(YOGA_TAG.name, { exact: true }).tap();
    await expect(yogaCheckbox).toBeChecked();
  });
});

test('the facet-selected catalog page has no axe accessibility violations', async ({ page }) => {
  await page.goto(
    searchPath({
      discipline: [YOGA_TAG.slug],
      level: [INTERMEDIATE_TAG.slug],
      equipment: [BLOCKS_TAG.slug],
      channel: [CHANNEL_ID],
    }),
  );
  await expect(filterGroup(page, 'Discipline')).toBeVisible();
  await expect(filterGroup(page, 'Experience level')).toBeVisible();
  await expect(filterGroup(page, 'Equipment')).toBeVisible();
  await expect(filterGroup(page, 'Channel')).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('an editorial facet value with markup is rendered as inert text and removed afterwards', async ({
  page,
}) => {
  const payload = `<script>alert('facet-${randomUUID()}')</script>`;
  const tag = await createTag(TEST_DATABASE_URL, {
    kind: 'discipline',
    name: payload,
    actorUserId: await seededAdminId(),
  });
  const dialogs: string[] = [];
  page.on('dialog', async (dialog) => {
    dialogs.push(dialog.message());
    await dialog.dismiss();
  });
  try {
    await page.goto('/');
    const group = filterGroup(page, 'Discipline');
    await expect(group).toBeVisible();
    const label = group.getByText(payload, { exact: true });
    await expect(label).toBeVisible();
    await expect(label).toHaveText(payload);
    await expect(group.locator('script')).toHaveCount(0);
    const injectedScripts = await page.locator('script').evaluateAll(
      (elements, text) => elements.filter((element) => element.textContent === text).length,
      payload,
    );
    expect(injectedScripts).toBe(0);
    expect(dialogs).toEqual([]);
  } finally {
    await queryRows(
      "DELETE FROM audit_events WHERE action = 'taxonomy.tag.created' AND metadata->>'tagId' = $1",
      [tag.id],
    );
    await queryRows('DELETE FROM tags WHERE id = $1', [tag.id]);
  }
});

test('the public catalog stays anonymous and hides non-public routines and channels', async ({
  page,
}) => {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL(/\/$/);
  await expect(searchLandmark(page)).toBeVisible();
  await expect(page.getByLabel(/search routines/i)).toBeVisible();
  for (const facet of TAG_FACET_GROUPS) {
    await expect(filterGroup(page, facet.legend)).toBeVisible();
  }
  const channelGroup = filterGroup(page, 'Channel');
  await expect(channelGroup).toBeVisible();
  const body = (await response?.text()) ?? '';
  for (const routine of NON_PUBLIC_ROUTINES) {
    expect(body).not.toContain(routine.title);
    await expect(page.locator(`a[href="/routines/${routine.id}"]`)).toHaveCount(0);
  }
  expect(body).not.toContain(DRAFT_ROUTINE_CHANNEL);
  expect(body).not.toContain(UNAVAILABLE_ROUTINE_CHANNEL);
  for (const hiddenChannel of [
    { id: DRAFT_CHANNEL_ID, displayName: DRAFT_ROUTINE_CHANNEL },
    { id: UNAVAILABLE_CHANNEL_ID, displayName: UNAVAILABLE_ROUTINE_CHANNEL },
  ]) {
    await expect(
      channelGroup.locator(`input[name="channel"][value="${hiddenChannel.id}"]`),
    ).toHaveCount(0);
    await expect(channelGroup.getByText(hiddenChannel.displayName, { exact: true })).toHaveCount(0);
  }
});
