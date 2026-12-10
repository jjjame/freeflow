import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import {
  DRAFT_ROUTINE_CHANNEL,
  PUBLISHED_ROUTINE_CHANNEL,
  PUBLISHED_ROUTINE_ID,
  PUBLISHED_ROUTINE_TITLE,
  UNAVAILABLE_ROUTINE_CHANNEL,
  UNAVAILABLE_ROUTINE_ID,
  UNAVAILABLE_ROUTINE_TITLE,
  UNPUBLISHED_ROUTINE_ID,
  UNPUBLISHED_ROUTINE_TITLE,
} from '../../src/lib/catalog-fixture';

const FAVOURITES_KEY = 'freeflow:favourites';
const PREFERENCES_KEY = 'freeflow:preferences';
const HISTORY_KEY = 'freeflow:recommendation-history';
const EMPTY_STATE =
  /(no|don't have|haven't|empty|none)[^.]{0,40}favourites|favourites[^.]{0,40}(empty|none)/i;
const NON_PERSISTENCE = /cannot be saved|not be saved|storage[^.]*unavailable/i;
const DEAD_ENTRY_MESSAGE = 'This routine is no longer available.';
const RETRYABLE_ERROR = /could not|couldn't|failed|error|try again|unable|went wrong|problem/i;

interface FavouriteSnapshot {
  id: string;
  title: string;
  channel: string;
}

const AVAILABLE: FavouriteSnapshot = {
  id: PUBLISHED_ROUTINE_ID,
  title: PUBLISHED_ROUTINE_TITLE,
  channel: PUBLISHED_ROUTINE_CHANNEL,
};

const UNAVAILABLE: FavouriteSnapshot = {
  id: UNAVAILABLE_ROUTINE_ID,
  title: UNAVAILABLE_ROUTINE_TITLE,
  channel: UNAVAILABLE_ROUTINE_CHANNEL,
};

const UNPUBLISHED: FavouriteSnapshot = {
  id: UNPUBLISHED_ROUTINE_ID,
  title: UNPUBLISHED_ROUTINE_TITLE,
  channel: DRAFT_ROUTINE_CHANNEL,
};

const MISSING: FavouriteSnapshot = {
  id: '00000000-0000-4000-8000-000000000000',
  title: 'Missing Snapshot Routine',
  channel: 'Missing Snapshot Channel',
};

function favouriteEnvelope(entries: unknown[]): string {
  return JSON.stringify({ version: 1, entries });
}

function preferenceEnvelope(value: unknown): string {
  return JSON.stringify({ version: 1, value });
}

function historyEnvelope(entries: unknown[]): string {
  return JSON.stringify({ version: 1, entries });
}

async function seedLocalStorage(page: Page, values: Record<string, string>): Promise<void> {
  await page.addInitScript((entries) => {
    for (const [key, value] of Object.entries(entries)) {
      window.localStorage.setItem(key, value);
    }
  }, values);
}

async function seedLocalStorageOnce(page: Page, values: Record<string, string>): Promise<void> {
  await page.addInitScript((entries) => {
    for (const [key, value] of Object.entries(entries)) {
      if (window.localStorage.getItem(key) === null) {
        window.localStorage.setItem(key, value);
      }
    }
  }, values);
}

async function readStored(page: Page, key: string): Promise<string | null> {
  return page.evaluate((storageKey) => window.localStorage.getItem(storageKey), key);
}

async function readFavourites(
  page: Page,
): Promise<{ version: number; entries: FavouriteSnapshot[] } | null> {
  const raw = await readStored(page, FAVOURITES_KEY);
  return raw === null
    ? null
    : (JSON.parse(raw) as { version: number; entries: FavouriteSnapshot[] });
}

async function storedKeys(page: Page): Promise<string[]> {
  return page.evaluate(() => Object.keys(window.localStorage));
}

function addFavouriteControl(page: Page): Locator {
  return page.getByRole('button', { name: /add.*favourites/i });
}

function removeFavouriteControl(page: Page): Locator {
  return page.getByRole('button', { name: /remove.*favourites/i });
}

function favouriteStatus(page: Page): Locator {
  return page.getByRole('status').filter({ hasText: /favourite/i });
}

function nonPersistenceNotice(page: Page): Locator {
  return page.getByRole('status').filter({ hasText: NON_PERSISTENCE });
}

function favouriteEntry(page: Page, title: string): Locator {
  return page.getByRole('main').getByRole('listitem').filter({ hasText: title });
}

function clearDataControl(page: Page): Locator {
  return page
    .getByRole('button', { name: /clear my data/i })
    .or(page.getByRole('link', { name: /clear my data/i }));
}

async function openRoutine(page: Page, id: string): Promise<void> {
  const response = await page.goto(`/routines/${id}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

async function stubPlayer(page: Page): Promise<void> {
  await page.route('https://www.youtube-nocookie.com/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><html><body>Player</body></html>',
    }),
  );
}

async function tabUntilFocused(page: Page, target: Locator, maximumSteps = 200): Promise<void> {
  if ((await target.count()) === 0) {
    return;
  }
  for (let step = 0; step < maximumSteps; step += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) {
      return;
    }
    await page.keyboard.press('Tab');
  }
}

async function expectVisibleFocus(target: Locator): Promise<void> {
  const styles = await target.evaluate((element) => {
    const computed = getComputedStyle(element);
    return { outlineStyle: computed.outlineStyle, outlineWidth: computed.outlineWidth };
  });
  expect(styles.outlineStyle).not.toBe('none');
  expect(styles.outlineWidth).not.toBe('0px');
}

function statusRoute(id: string): string {
  return `**/api/routines/${id}/status`;
}

function liveRegion(page: Page, text: string | RegExp): Locator {
  return page
    .locator('[role="alert"], [role="status"], [aria-live]')
    .filter({ hasText: text })
    .first();
}

async function expectAnnounced(page: Page, text: string | RegExp): Promise<void> {
  const region = liveRegion(page, text);
  await expect(region).toBeVisible();
  const semantics = await region.evaluate((element) => ({
    role: element.getAttribute('role'),
    ariaLive: element.getAttribute('aria-live'),
  }));
  expect(
    semantics.role === 'alert' || semantics.role === 'status' || Boolean(semantics.ariaLive),
  ).toBe(true);
}

async function expectTouchTarget(target: Locator): Promise<void> {
  const box = await target.boundingBox();
  expect(box).not.toBeNull();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflowsHorizontally = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflowsHorizontally).toBe(false);
}

async function expectDeadEntry(entry: Locator, snapshot: FavouriteSnapshot): Promise<void> {
  await expect(entry).toContainText(snapshot.title);
  await expect(entry).toContainText(snapshot.channel);
  await expect(entry).toContainText(DEAD_ENTRY_MESSAGE);
  await expect(entry).not.toContainText(/\bunavailable\b/i);
  await expect(entry.getByRole('link', { name: snapshot.title })).toHaveCount(0);
  await expect(entry.locator(`a[href="/routines/${snapshot.id}"]`)).toHaveCount(0);
  await expect(entry.getByRole('button', { name: /remove/i })).toHaveAccessibleName(
    new RegExp(snapshot.title, 'i'),
  );
}

async function expectRetryableErrorEntry(
  entry: Locator,
  snapshot: FavouriteSnapshot,
): Promise<Locator> {
  await expect(entry).toContainText(snapshot.title);
  await expect(entry).toContainText(snapshot.channel);
  await expect(entry).not.toContainText(DEAD_ENTRY_MESSAGE);
  await expect(entry).toContainText(RETRYABLE_ERROR);
  const retry = entry.getByRole('button', { name: /retry/i });
  await expect(retry).toBeVisible();
  return retry;
}

test('links the favourites page from public navigation on every page', async ({ page }) => {
  const paths = ['/', `/routines/${PUBLISHED_ROUTINE_ID}`, '/privacy/data-request', '/favourites'];

  for (const path of paths) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    const link = page.getByRole('link', { name: /favourites/i }).first();
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', '/favourites');
  }
});

test('adds one exact favourite, persists it across reload and removes it persistently', async ({
  page,
}) => {
  await openRoutine(page, PUBLISHED_ROUTINE_ID);
  const add = addFavouriteControl(page);
  await expect(add).toHaveAttribute('aria-pressed', 'false');

  await add.click();

  const remove = removeFavouriteControl(page);
  await expect(remove).toHaveAttribute('aria-pressed', 'true');
  await expect(favouriteStatus(page)).toContainText(/added|saved/i);
  expect(await readFavourites(page)).toEqual({ version: 1, entries: [AVAILABLE] });

  await page.reload();

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(PUBLISHED_ROUTINE_TITLE);
  await expect(removeFavouriteControl(page)).toHaveAttribute('aria-pressed', 'true');
  expect(await readFavourites(page)).toEqual({ version: 1, entries: [AVAILABLE] });

  await removeFavouriteControl(page).click();

  await expect(addFavouriteControl(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(favouriteStatus(page)).toContainText(/removed/i);
  expect(await readFavourites(page)).toEqual({ version: 1, entries: [] });

  await page.reload();

  await expect(addFavouriteControl(page)).toHaveAttribute('aria-pressed', 'false');
  expect(await readFavourites(page)).toEqual({ version: 1, entries: [] });
});

test('keeps one favourite when two pages loaded before saving both add it', async ({ context }) => {
  const first = await context.newPage();
  const second = await context.newPage();
  await openRoutine(first, PUBLISHED_ROUTINE_ID);
  await openRoutine(second, PUBLISHED_ROUTINE_ID);
  await expect(addFavouriteControl(first)).toBeVisible();
  await expect(addFavouriteControl(second)).toBeVisible();

  await addFavouriteControl(first).click();
  await addFavouriteControl(second).click();

  expect(await readFavourites(first)).toEqual({ version: 1, entries: [AVAILABLE] });

  await first.reload();

  await expect(removeFavouriteControl(first)).toHaveAttribute('aria-pressed', 'true');
  expect(await readFavourites(first)).toEqual({ version: 1, entries: [AVAILABLE] });
});

test('favourites a source-unavailable routine and identifies and removes it without an account', async ({
  page,
}) => {
  await openRoutine(page, UNAVAILABLE_ROUTINE_ID);
  await expect(page.getByRole('status').filter({ hasText: /source.*unavailable/i })).toBeVisible();
  await expect(addFavouriteControl(page)).toBeVisible();

  await addFavouriteControl(page).click();

  await expect(removeFavouriteControl(page)).toHaveAttribute('aria-pressed', 'true');
  expect(await readFavourites(page)).toEqual({ version: 1, entries: [UNAVAILABLE] });

  await page.goto('/favourites');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/favourites/i);
  const entry = favouriteEntry(page, UNAVAILABLE_ROUTINE_TITLE);
  await expect(entry).toContainText(UNAVAILABLE_ROUTINE_CHANNEL);
  await expect(entry).toContainText(/unavailable/i);
  await expect(entry).not.toContainText(DEAD_ENTRY_MESSAGE);
  await expect(entry.getByRole('button', { name: /retry/i })).toHaveCount(0);
  await expect(entry.getByRole('link', { name: UNAVAILABLE_ROUTINE_TITLE })).toHaveAttribute(
    'href',
    `/routines/${UNAVAILABLE_ROUTINE_ID}`,
  );
  const remove = entry.getByRole('button', { name: /remove/i });
  await expect(remove).toHaveAccessibleName(new RegExp(UNAVAILABLE_ROUTINE_TITLE, 'i'));

  await remove.click();

  await expect(entry).toHaveCount(0);
  await expect(page.getByRole('main')).toContainText(EMPTY_STATE);
  expect(await readFavourites(page)).toEqual({ version: 1, entries: [] });
  await expect(page.getByRole('link', { name: /sign in|log in/i })).toHaveCount(0);
});

test('renders seeded draft and deleted favourites as local dead entries with unlinked snapshots', async ({
  page,
}) => {
  await seedLocalStorage(page, {
    [FAVOURITES_KEY]: favouriteEnvelope([AVAILABLE, UNPUBLISHED, MISSING]),
  });

  const response = await page.goto('/favourites');
  expect(response?.status()).toBe(200);

  const availableEntry = favouriteEntry(page, PUBLISHED_ROUTINE_TITLE);
  await expect(availableEntry).toContainText(PUBLISHED_ROUTINE_CHANNEL);
  await expect(availableEntry).not.toContainText(DEAD_ENTRY_MESSAGE);
  await expect(availableEntry.getByRole('button', { name: /remove/i })).toHaveAccessibleName(
    new RegExp(PUBLISHED_ROUTINE_TITLE, 'i'),
  );
  await expect(availableEntry.getByRole('link', { name: PUBLISHED_ROUTINE_TITLE })).toHaveAttribute(
    'href',
    `/routines/${PUBLISHED_ROUTINE_ID}`,
  );

  const unpublishedEntry = favouriteEntry(page, UNPUBLISHED_ROUTINE_TITLE);
  await expectDeadEntry(unpublishedEntry, UNPUBLISHED);

  const missingEntry = favouriteEntry(page, MISSING.title);
  await expectDeadEntry(missingEntry, MISSING);

  await unpublishedEntry.getByRole('button', { name: /remove/i }).click();
  await expect(unpublishedEntry).toHaveCount(0);
  await missingEntry.getByRole('button', { name: /remove/i }).click();
  await expect(missingEntry).toHaveCount(0);
  await expect(availableEntry).toBeVisible();
  expect(await readFavourites(page)).toEqual({ version: 1, entries: [AVAILABLE] });
});

test('keeps a dead favourite across reload and removes it locally without a request', async ({
  page,
}) => {
  await seedLocalStorageOnce(page, {
    [FAVOURITES_KEY]: favouriteEnvelope([AVAILABLE, MISSING]),
  });
  const mutations: string[] = [];
  page.on('request', (request) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())) {
      mutations.push(`${request.method()} ${request.url()}`);
    }
  });

  const response = await page.goto('/favourites');
  expect(response?.status()).toBe(200);
  await expectDeadEntry(favouriteEntry(page, MISSING.title), MISSING);

  const reloadResponse = await page.reload();
  expect(reloadResponse?.status()).toBe(200);
  await expectDeadEntry(favouriteEntry(page, MISSING.title), MISSING);
  await expect(
    favouriteEntry(page, PUBLISHED_ROUTINE_TITLE).getByRole('link', {
      name: PUBLISHED_ROUTINE_TITLE,
    }),
  ).toBeVisible();

  await favouriteEntry(page, MISSING.title)
    .getByRole('button', { name: /remove/i })
    .click();

  await expect(favouriteEntry(page, MISSING.title)).toHaveCount(0);
  await expect(page.getByRole('main')).not.toContainText(DEAD_ENTRY_MESSAGE);
  expect(await readFavourites(page)).toEqual({ version: 1, entries: [AVAILABLE] });
  expect(mutations).toEqual([]);
  await expect(page.getByRole('link', { name: /sign in|log in/i })).toHaveCount(0);
});

for (const statusFailure of [
  { description: 'a network failure', fail: (route: Route) => route.abort() },
  {
    description: 'a 503 response',
    fail: (route: Route) => route.fulfill({ status: 503, body: 'Service unavailable' }),
  },
]) {
  test(`shows a retryable error for ${statusFailure.description} and recovers that entry on retry`, async ({
    page,
  }) => {
    await seedLocalStorage(page, {
      [FAVOURITES_KEY]: favouriteEnvelope([AVAILABLE, MISSING]),
    });
    await page.route(statusRoute(MISSING.id), statusFailure.fail);
    const statusRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/status')) {
        statusRequests.push(request.url());
      }
    });

    const response = await page.goto('/favourites');
    expect(response?.status()).toBe(200);

    const availableEntry = favouriteEntry(page, PUBLISHED_ROUTINE_TITLE);
    await expect(
      availableEntry.getByRole('link', { name: PUBLISHED_ROUTINE_TITLE }),
    ).toHaveAttribute('href', `/routines/${PUBLISHED_ROUTINE_ID}`);

    const retry = await expectRetryableErrorEntry(favouriteEntry(page, MISSING.title), MISSING);

    await page.unroute(statusRoute(MISSING.id));
    await retry.click();

    const recoveredEntry = favouriteEntry(page, MISSING.title);
    await expectDeadEntry(recoveredEntry, MISSING);
    await expect(recoveredEntry.getByRole('button', { name: /retry/i })).toHaveCount(0);
    await expect
      .poll(() => statusRequests.filter((url) => url.includes(MISSING.id)).length)
      .toBe(2);
    await expect
      .poll(() => statusRequests.filter((url) => url.includes(PUBLISHED_ROUTINE_ID)).length)
      .toBe(1);
  });
}

test('retrying a failed favourite restores its source-unavailable presentation', async ({
  page,
}) => {
  await seedLocalStorage(page, { [FAVOURITES_KEY]: favouriteEnvelope([UNAVAILABLE]) });
  await page.route(statusRoute(UNAVAILABLE.id), (route) => route.abort());

  const response = await page.goto('/favourites');
  expect(response?.status()).toBe(200);

  const entry = favouriteEntry(page, UNAVAILABLE_ROUTINE_TITLE);
  const retry = await expectRetryableErrorEntry(entry, UNAVAILABLE);

  await page.unroute(statusRoute(UNAVAILABLE.id));
  await retry.click();

  await expect(entry).toContainText(/unavailable/i);
  await expect(entry).not.toContainText(DEAD_ENTRY_MESSAGE);
  await expect(entry.getByRole('link', { name: UNAVAILABLE_ROUTINE_TITLE })).toHaveAttribute(
    'href',
    `/routines/${UNAVAILABLE_ROUTINE_ID}`,
  );
});

test('announces a dead favourite and supports keyboard and touch removal at a narrow viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await seedLocalStorage(page, { [FAVOURITES_KEY]: favouriteEnvelope([MISSING]) });

  const response = await page.goto('/favourites');
  expect(response?.status()).toBe(200);

  const entry = favouriteEntry(page, MISSING.title);
  await expectDeadEntry(entry, MISSING);
  await expectAnnounced(page, DEAD_ENTRY_MESSAGE);

  const remove = entry.getByRole('button', { name: /remove/i });
  await expectTouchTarget(remove);
  await expectNoHorizontalOverflow(page);
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);

  await tabUntilFocused(page, remove);
  await expect(remove).toBeFocused();
  await expectVisibleFocus(remove);
  await page.keyboard.press('Space');
  await expect(entry).toHaveCount(0);
});

test('announces a retryable favourite error and supports keyboard and touch retry at a narrow viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await seedLocalStorage(page, { [FAVOURITES_KEY]: favouriteEnvelope([MISSING]) });
  await page.route(statusRoute(MISSING.id), (route) => route.abort());

  const response = await page.goto('/favourites');
  expect(response?.status()).toBe(200);

  const entry = favouriteEntry(page, MISSING.title);
  const retry = await expectRetryableErrorEntry(entry, MISSING);
  await expectAnnounced(page, RETRYABLE_ERROR);

  await expectTouchTarget(retry);
  await expectNoHorizontalOverflow(page);
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);

  await tabUntilFocused(page, retry);
  await expect(retry).toBeFocused();
  await expectVisibleFocus(retry);
  await page.unroute(statusRoute(MISSING.id));
  await page.keyboard.press('Enter');
  await expectDeadEntry(favouriteEntry(page, MISSING.title), MISSING);
});

test('recovers valid favourites from partially invalid stored data', async ({ page }) => {
  const invalidTitle = 'Invalid Stored Favourite';
  await seedLocalStorage(page, {
    [FAVOURITES_KEY]: favouriteEnvelope([
      AVAILABLE,
      { id: '   ', title: invalidTitle, channel: 'Invalid Channel' },
      { id: 'blank-title', title: '   ', channel: 'Invalid Channel' },
      'not an object',
    ]),
    [PREFERENCES_KEY]: preferenceEnvelope({
      body: ['full-body'],
      discipline: null,
      level: 'beginner',
      equipment: 7,
      duration: [],
    }),
    [HISTORY_KEY]: historyEnvelope([PUBLISHED_ROUTINE_ID, 7, '', PUBLISHED_ROUTINE_ID]),
  });

  const response = await page.goto('/favourites');
  expect(response?.status()).toBe(200);

  await expect(favouriteEntry(page, PUBLISHED_ROUTINE_TITLE)).toBeVisible();
  await expect(page.getByText(invalidTitle)).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(1);
});

test('discards a wrong-version favourites value and keeps unrelated storage', async ({ page }) => {
  await seedLocalStorage(page, {
    [FAVOURITES_KEY]: JSON.stringify({ version: 2, entries: [AVAILABLE] }),
    'unrelated-app-key': 'keep-me',
  });

  const response = await page.goto('/favourites');
  expect(response?.status()).toBe(200);

  await expect(page.getByRole('main')).toContainText(EMPTY_STATE);
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(0);
  expect(await storedKeys(page)).toContain('unrelated-app-key');
});

test('discards malformed favourites JSON and renders the empty state', async ({ page }) => {
  await seedLocalStorage(page, { [FAVOURITES_KEY]: '{' });

  const response = await page.goto('/favourites');
  expect(response?.status()).toBe(200);

  await expect(page.getByRole('main')).toContainText(EMPTY_STATE);
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(0);
});

test('blocked storage keeps catalog, memory favourites and playback working with a notice', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const fail = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    Storage.prototype.getItem = fail;
    Storage.prototype.setItem = fail;
    Storage.prototype.removeItem = fail;
  });
  await stubPlayer(page);

  const catalogResponse = await page.goto('/');
  expect(catalogResponse?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Routine catalog' })).toBeVisible();
  await expect(nonPersistenceNotice(page)).toBeVisible();

  await page.getByRole('main').getByRole('link', { name: PUBLISHED_ROUTINE_TITLE }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(PUBLISHED_ROUTINE_TITLE);
  await expect(nonPersistenceNotice(page)).toBeVisible();

  await addFavouriteControl(page).click();
  await expect(removeFavouriteControl(page)).toHaveAttribute('aria-pressed', 'true');

  await page
    .getByRole('navigation', { name: 'Primary' })
    .getByRole('link', { name: 'Freeflow' })
    .click();
  await expect(page.getByRole('heading', { name: 'Routine catalog' })).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: PUBLISHED_ROUTINE_TITLE }).click();

  await expect(removeFavouriteControl(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(nonPersistenceNotice(page)).toBeVisible();
  await page.getByRole('button', { name: /play video/i }).click();
  await expect(page.locator('iframe')).toHaveCount(1);
});

test('full storage keeps favourites usable in memory and shows a non-persistence notice', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = function () {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });

  const response = await page.goto(`/routines/${PUBLISHED_ROUTINE_ID}`);
  expect(response?.status()).toBe(200);
  await expect(nonPersistenceNotice(page)).toBeVisible();

  await addFavouriteControl(page).click();

  await expect(removeFavouriteControl(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(favouriteStatus(page)).toContainText(/added|saved/i);

  const favouritesLink = page.getByRole('link', { name: /favourites/i }).first();
  await expect(favouritesLink).toBeVisible();
  await favouritesLink.click();

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/favourites/i);
  const entry = favouriteEntry(page, PUBLISHED_ROUTINE_TITLE);
  await expect(entry).toContainText(PUBLISHED_ROUTINE_CHANNEL);
  await expect(nonPersistenceNotice(page)).toBeVisible();

  await entry.getByRole('button', { name: /remove/i }).click();

  await expect(entry).toHaveCount(0);
  expect(await readStored(page, FAVOURITES_KEY)).toBeNull();
});

test('Clear my data removes every product key, keeps unrelated storage and sends no mutation', async ({
  page,
}) => {
  await seedLocalStorage(page, {
    [FAVOURITES_KEY]: favouriteEnvelope([AVAILABLE, MISSING]),
    [PREFERENCES_KEY]: preferenceEnvelope({
      body: ['full-body'],
      discipline: [],
      level: [],
      equipment: [],
      duration: [],
    }),
    [HISTORY_KEY]: historyEnvelope([PUBLISHED_ROUTINE_ID]),
    'freeflow:future-state': JSON.stringify({ version: 1, entries: [] }),
    'unrelated-app-key': 'keep-me',
    'otherfreeflow:state': 'keep-me-too',
  });
  const mutations: string[] = [];
  page.on('request', (request) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())) {
      mutations.push(`${request.method()} ${request.url()}`);
    }
  });

  const favouritesResponse = await page.goto('/favourites');
  expect(favouritesResponse?.status()).toBe(200);
  await expectDeadEntry(favouriteEntry(page, MISSING.title), MISSING);

  const response = await page.goto('/privacy/data-request');
  expect(response?.status()).toBe(200);

  await clearDataControl(page).click();

  await expect(page.getByRole('status')).toContainText(/clear/i);
  const keys = await storedKeys(page);
  expect(keys).not.toContain(FAVOURITES_KEY);
  expect(keys).not.toContain(PREFERENCES_KEY);
  expect(keys).not.toContain(HISTORY_KEY);
  expect(keys).not.toContain('freeflow:future-state');
  expect(keys).toContain('unrelated-app-key');
  expect(keys).toContain('otherfreeflow:state');
  expect(await readStored(page, 'unrelated-app-key')).toBe('keep-me');
  expect(await readStored(page, 'otherfreeflow:state')).toBe('keep-me-too');
  expect(mutations).toEqual([]);

  const favouritesLink = page.getByRole('link', { name: /favourites/i }).first();
  await expect(favouritesLink).toBeVisible();
  await favouritesLink.click();

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/favourites/i);
  await expect(page.getByRole('main')).toContainText(EMPTY_STATE);
  await expect(page.getByRole('main')).not.toContainText(DEAD_ENTRY_MESSAGE);
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(0);
});

test('favourites page supports keyboard removal, axe and a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await seedLocalStorage(page, { [FAVOURITES_KEY]: favouriteEnvelope([AVAILABLE, UNPUBLISHED]) });

  const response = await page.goto('/favourites');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/favourites/i);

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);

  const overflowsHorizontally = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflowsHorizontally).toBe(false);

  const removeButtons = page.getByRole('main').getByRole('button', { name: /remove/i });
  await expect(removeButtons).toHaveCount(2);
  for (const button of await removeButtons.all()) {
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }

  const unpublishedEntry = favouriteEntry(page, UNPUBLISHED_ROUTINE_TITLE);
  const unpublishedRemove = unpublishedEntry.getByRole('button', { name: /remove/i });
  await tabUntilFocused(page, unpublishedRemove);
  await expect(unpublishedRemove).toBeFocused();
  await expectVisibleFocus(unpublishedRemove);
  await page.keyboard.press('Enter');
  await expect(unpublishedEntry).toHaveCount(0);
});

test('the empty favourites state has no axe violations and links to the catalog', async ({
  page,
}) => {
  const response = await page.goto('/favourites');
  expect(response?.status()).toBe(200);

  await expect(page.getByRole('main')).toContainText(EMPTY_STATE);
  const catalogLink = page
    .getByRole('main')
    .getByRole('link', { name: /catalog|browse|routines/i })
    .first();
  await expect(catalogLink).toBeVisible();
  await expect(catalogLink).toHaveAttribute('href', '/');

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('the favourite toggle is keyboard operable with visible focus and announcements', async ({
  page,
}) => {
  await openRoutine(page, PUBLISHED_ROUTINE_ID);
  const add = addFavouriteControl(page);

  await tabUntilFocused(page, add);
  await expect(add).toBeFocused();
  await expectVisibleFocus(add);
  await page.keyboard.press('Enter');

  const remove = removeFavouriteControl(page);
  await expect(remove).toHaveAttribute('aria-pressed', 'true');
  await expect(favouriteStatus(page)).toContainText(/added|saved/i);

  await page.keyboard.press('Space');

  await expect(addFavouriteControl(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(favouriteStatus(page)).toContainText(/removed/i);
});

test('local-data flows send no write requests and never include keys or snapshots', async ({
  page,
}) => {
  const requests: { method: string; url: string; body: string | null }[] = [];
  page.on('request', (request) => {
    requests.push({ method: request.method(), url: request.url(), body: request.postData() });
  });
  await seedLocalStorage(page, { [FAVOURITES_KEY]: favouriteEnvelope([AVAILABLE, UNPUBLISHED]) });

  await page.goto('/favourites');
  await expect(favouriteEntry(page, PUBLISHED_ROUTINE_TITLE)).toBeVisible();
  await favouriteEntry(page, PUBLISHED_ROUTINE_TITLE)
    .getByRole('button', { name: /remove/i })
    .click();

  const brandLink = page
    .getByRole('navigation', { name: 'Primary' })
    .getByRole('link', { name: 'Freeflow' });
  await expect(brandLink).toBeVisible();
  await brandLink.click();
  const routineLink = page.getByRole('main').getByRole('link', { name: PUBLISHED_ROUTINE_TITLE });
  await expect(routineLink).toBeVisible();
  await routineLink.click();
  await addFavouriteControl(page).click();

  const favouritesLink = page.getByRole('link', { name: /favourites/i }).first();
  await expect(favouritesLink).toBeVisible();
  await favouritesLink.click();
  await expect(favouriteEntry(page, PUBLISHED_ROUTINE_TITLE)).toBeVisible();
  await favouriteEntry(page, PUBLISHED_ROUTINE_TITLE)
    .getByRole('button', { name: /remove/i })
    .click();

  const privacyLink = page.getByRole('contentinfo').getByRole('link', { name: /privacy/i });
  await expect(privacyLink).toBeVisible();
  await privacyLink.click();
  const clear = clearDataControl(page);
  await expect(clear).toBeVisible();
  await clear.click();
  await expect(page.getByRole('status')).toContainText(/clear/i);

  expect(
    requests.filter((request) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)),
  ).toEqual([]);
  const forbidden = [
    'freeflow:',
    PUBLISHED_ROUTINE_TITLE,
    PUBLISHED_ROUTINE_CHANNEL,
    UNAVAILABLE_ROUTINE_TITLE,
    UNAVAILABLE_ROUTINE_CHANNEL,
  ];
  for (const request of requests) {
    expect(request.url).not.toMatch(/\/api\/auth|\/admin|\/login/i);
    const decodedUrl = decodeURIComponent(request.url);
    for (const value of forbidden) {
      expect(decodedUrl).not.toContain(value);
      expect(request.body ?? '').not.toContain(value);
    }
  }
});
