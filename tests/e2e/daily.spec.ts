import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page, type Response } from '@playwright/test';
import pg from 'pg';
import {
  CHANNEL_ID,
  GENERAL_POOL_ROUTINE_IDS,
  HAMSTRINGS_TAG,
  INTERMEDIATE_TAG,
  PUBLISHED_ROUTINE_ID,
  PUBLISHED_ROUTINE_TITLE,
  SECOND_CHANNEL_ID,
  STRAP_TAG,
  STRETCHING_TAG,
} from '../../src/lib/catalog-fixture';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

test.use({ timezoneId: 'UTC' });

const PREFERENCES_KEY = 'freeflow:preferences';
const DAILY_SELECTION_KEY = 'freeflow:daily-selection';
const LOCAL_DATE = '2026-05-17';
const POST_RUN_ROUTINE_ID = '10000000-0000-4000-8000-000000000016';
const POST_RUN_TITLE = 'Post-Run Recovery';
const POST_RUN_CHANNEL = 'MOBILITY LAB';
const APP_ORIGIN = 'http://127.0.0.1:4173';
const SEEDED_ADMIN = { email: 'admin@freeflow.test', password: 'freeflow-test-admin-password' };
const NON_PERSISTENCE = /cannot be saved|not be saved|storage[^.]*unavailable/i;

interface StoredPreferences {
  version: number;
  value: unknown;
}

interface StoredSelection {
  version: number;
  value: { date: string; preferencesKey: string; routineId: string };
}

interface FreshDailyRoutine {
  routineId: string;
  channelId: string;
  title: string;
  channelName: string;
}

interface Submission {
  url: string;
  fields: Record<string, string>;
}

const CANONICAL_SIX = {
  body: ['hamstrings'],
  discipline: ['stretching'],
  level: ['intermediate'],
  equipment: ['strap'],
  duration: ['10-20'],
  channel: [SECOND_CHANNEL_ID],
};

function uniqueToken(): string {
  return randomUUID().replaceAll('-', '').slice(0, 12);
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

async function fixLocalDate(page: Page): Promise<void> {
  await page.addInitScript(
    (fixedTime) => {
      const NativeDate = Date;
      globalThis.Date = new Proxy(NativeDate, {
        construct(target, args) {
          return Reflect.construct(target, args.length === 0 ? [fixedTime] : args);
        },
        get(target, property, receiver) {
          if (property === 'now') {
            return () => fixedTime;
          }
          return Reflect.get(target, property, receiver);
        },
      }) as DateConstructor;
    },
    Date.UTC(2026, 4, 17, 12, 0, 0),
  );
}

async function readStored(page: Page, key: string): Promise<string | null> {
  return page.evaluate((storageKey) => window.localStorage.getItem(storageKey), key);
}

async function readPreferences(page: Page): Promise<StoredPreferences | null> {
  const raw = await readStored(page, PREFERENCES_KEY);
  return raw === null ? null : (JSON.parse(raw) as StoredPreferences);
}

async function readDailySelection(page: Page): Promise<StoredSelection | null> {
  const raw = await readStored(page, DAILY_SELECTION_KEY);
  return raw === null ? null : (JSON.parse(raw) as StoredSelection);
}

async function openDaily(page: Page): Promise<void> {
  await fixLocalDate(page);
  const response = await page.goto('/daily');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

function facetGroup(page: Page, name: RegExp | string): Locator {
  return page.getByRole('group', { name });
}

function facetCheckbox(
  page: Page,
  groupName: RegExp | string,
  optionName: RegExp | string,
): Locator {
  return facetGroup(page, groupName).getByRole('checkbox', { name: optionName, exact: true });
}

async function selectSix(page: Page): Promise<void> {
  await facetCheckbox(page, /body focus/i, 'Hamstrings').check();
  await facetCheckbox(page, /duration/i, /10.*20 min/i).check();
  await facetCheckbox(page, /discipline/i, 'Stretching').check();
  await facetCheckbox(page, /experience level/i, 'Intermediate').check();
  await facetCheckbox(page, /equipment/i, 'Strap').check();
  await facetCheckbox(page, /channel/i, POST_RUN_CHANNEL).check();
}

async function selectMorningSix(page: Page): Promise<void> {
  await facetCheckbox(page, /body focus/i, 'Hamstrings').uncheck();
  await facetCheckbox(page, /body focus/i, 'Upper Body').check();
  await facetCheckbox(page, /discipline/i, 'Stretching').uncheck();
  await facetCheckbox(page, /discipline/i, 'Yoga').check();
  await facetCheckbox(page, /channel/i, POST_RUN_CHANNEL).uncheck();
  await facetCheckbox(page, /channel/i, 'Free Flow Studio').check();
}

async function selectNoMatchSix(page: Page): Promise<void> {
  await facetCheckbox(page, /body focus/i, 'Upper Body').uncheck();
  await facetCheckbox(page, /body focus/i, 'Hamstrings').check();
  await facetCheckbox(page, /discipline/i, 'Yoga').uncheck();
  await facetCheckbox(page, /discipline/i, 'Stretching').check();
}

function savePreferences(page: Page): Locator {
  return page.getByRole('button', { name: /save preferences/i });
}

async function expectAllFacetGroups(page: Page): Promise<void> {
  for (const name of [
    /body focus/i,
    /duration/i,
    /discipline/i,
    /experience level/i,
    /equipment/i,
    /channel/i,
  ]) {
    await expect(facetGroup(page, name)).toBeVisible();
  }
}

async function saveAndWait(page: Page): Promise<Response> {
  const responsePromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/daily' && response.request().method() === 'GET',
  );
  await savePreferences(page).click();
  return responsePromise;
}

function nonPersistenceNotice(page: Page): Locator {
  return page.getByRole('status').filter({ hasText: NON_PERSISTENCE });
}

function noMatchMessage(page: Page): Locator {
  return page
    .getByRole('main')
    .getByText(/no (matching )?(routine|match)|could not find a routine|no daily routine/i)
    .first();
}

async function routineHrefs(page: Page): Promise<string[]> {
  return page
    .getByRole('main')
    .getByRole('link')
    .evaluateAll((links) =>
      links
        .map((link) => link.getAttribute('href') ?? '')
        .filter((href) => href.startsWith('/routines/')),
    );
}

async function insertDailyRoutine(input: {
  title: string;
  channelName: string;
  status?: 'draft' | 'published' | 'unpublished';
}): Promise<FreshDailyRoutine> {
  const channelId = randomUUID();
  const routineId = randomUUID();
  const videoId = `e2e${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  await queryRows(
    'INSERT INTO channels (id, youtube_channel_id, display_name) VALUES ($1, $2, $3)',
    [channelId, `UC-${randomUUID()}`, input.channelName],
  );
  await queryRows(
    `INSERT INTO routines (
       id, youtube_video_id, channel_id, title, source_title, source_description,
       duration_seconds, status, source_status, classification
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'available', 'clear')`,
    [
      routineId,
      videoId,
      channelId,
      input.title,
      `${input.title} Source`,
      'Synthetic daily e2e source',
      616,
      input.status ?? 'published',
    ],
  );
  for (const tagId of [HAMSTRINGS_TAG.id, STRETCHING_TAG.id, INTERMEDIATE_TAG.id, STRAP_TAG.id]) {
    await queryRows('INSERT INTO routine_tags (routine_id, tag_id) VALUES ($1, $2)', [
      routineId,
      tagId,
    ]);
  }
  return { routineId, channelId, title: input.title, channelName: input.channelName };
}

async function removeDailyRoutine(routine: FreshDailyRoutine): Promise<void> {
  await queryRows('DELETE FROM routine_tags WHERE routine_id = $1', [routine.routineId]);
  await queryRows("DELETE FROM audit_events WHERE metadata->>'routineId' = $1", [
    routine.routineId,
  ]);
  await queryRows('DELETE FROM routines WHERE id = $1', [routine.routineId]);
  await queryRows('DELETE FROM channels WHERE id = $1', [routine.channelId]);
}

async function insertAdminDraft(): Promise<{ id: string; title: string }> {
  const id = randomUUID();
  const title = `Daily Admin Draft ${uniqueToken()}`;
  await queryRows(
    `INSERT INTO routines (
       id, youtube_video_id, channel_id, title, source_title, source_description,
       duration_seconds, status, source_status, classification
     ) VALUES ($1, $2, $3, $4, $5, $6, 700, 'draft', 'available', 'clear')`,
    [id, `e2e${uniqueToken()}`, CHANNEL_ID, title, `${title} Source`, 'Synthetic admin draft'],
  );
  return { id, title };
}

async function removeAdminDraft(id: string): Promise<void> {
  await queryRows('DELETE FROM routine_tags WHERE routine_id = $1', [id]);
  await queryRows("DELETE FROM audit_events WHERE metadata->>'routineId' = $1", [id]);
  await queryRows('DELETE FROM routines WHERE id = $1', [id]);
}

async function routinePoolState(
  routineId: string,
): Promise<{ general_daily: boolean; version: number } | undefined> {
  const rows = await queryRows('SELECT general_daily, version FROM routines WHERE id = $1', [
    routineId,
  ]);
  return rows[0] as { general_daily: boolean; version: number } | undefined;
}

async function generalPoolAudit(routineId: string): Promise<Record<string, unknown>[]> {
  return queryRows(
    `SELECT action, actor_user_id, metadata
       FROM audit_events
      WHERE action = 'routine.general_pool.updated' AND metadata->>'routineId' = $1
      ORDER BY created_at ASC, ctid ASC`,
    [routineId],
  );
}

async function seededAdminId(): Promise<string> {
  const rows = await queryRows('SELECT id FROM users WHERE email = $1', [SEEDED_ADMIN.email]);
  return String(rows[0]?.id);
}

async function signIn(page: Page): Promise<void> {
  await page.goto('/admin/login');
  await page.getByLabel(/^email/i).fill(SEEDED_ADMIN.email);
  await page.getByLabel(/^password/i).fill(SEEDED_ADMIN.password);
  await Promise.all([
    page.waitForURL(/\/admin$/),
    page.getByRole('button', { name: 'Sign in' }).click(),
  ]);
}

function generalPoolCheckbox(page: Page): Locator {
  return page.getByRole('checkbox', { name: /general.*pool/i });
}

function generalPoolForm(page: Page): Locator {
  return page.locator('form').filter({ has: generalPoolCheckbox(page) });
}

function generalPoolSubmit(page: Page): Locator {
  return generalPoolForm(page).getByRole('button', { name: /save|update|apply/i });
}

async function submissionFor(page: Page, form: Locator, button: Locator): Promise<Submission> {
  const action =
    (await button.getAttribute('formaction')) ?? (await form.getAttribute('action')) ?? '';
  const fields = await form.evaluate((element) => {
    const data = new FormData(element as HTMLFormElement);
    const values: Record<string, string> = {};
    for (const [key, value] of data.entries()) {
      if (typeof value === 'string') {
        values[key] = value;
      }
    }
    return values;
  });
  return { url: new URL(action, page.url()).toString(), fields };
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

test('AC1 saves canonical six-facet preferences locally and requests a GET daily result', async ({
  page,
}) => {
  const requests: { method: string; url: string }[] = [];
  page.on('request', (request) => {
    requests.push({ method: request.method(), url: request.url() });
  });

  await openDaily(page);
  await selectSix(page);

  const response = await saveAndWait(page);
  expect(response.status()).toBe(200);
  expect(response.headers()['cache-control']).toMatch(/no-store/i);

  const result = (await response.json()) as {
    status: string;
    date: string;
    preferences: unknown;
    preferencesKey: string;
    routine: { id: string } | null;
  };
  expect(result).toMatchObject({
    status: 'selected',
    date: LOCAL_DATE,
    preferences: CANONICAL_SIX,
    routine: { id: POST_RUN_ROUTINE_ID },
  });

  const apiUrl = new URL(response.url());
  expect(apiUrl.searchParams.get('date')).toBe(LOCAL_DATE);
  expect(apiUrl.searchParams.getAll('body')).toEqual(['hamstrings']);
  expect(apiUrl.searchParams.getAll('discipline')).toEqual(['stretching']);
  expect(apiUrl.searchParams.getAll('level')).toEqual(['intermediate']);
  expect(apiUrl.searchParams.getAll('equipment')).toEqual(['strap']);
  expect(apiUrl.searchParams.getAll('duration')).toEqual(['10-20']);
  expect(apiUrl.searchParams.getAll('channel')).toEqual([SECOND_CHANNEL_ID]);
  expect(apiUrl.searchParams.has('q')).toBe(false);
  expect(apiUrl.searchParams.has('query')).toBe(false);

  expect(await readPreferences(page)).toEqual({ version: 1, value: CANONICAL_SIX });

  const selection = await readDailySelection(page);
  expect(selection?.version).toBe(1);
  expect(selection?.value.date).toBe(LOCAL_DATE);
  expect(selection?.value.routineId).toBe(POST_RUN_ROUTINE_ID);
  expect(selection?.value.preferencesKey).toBe(result.preferencesKey);

  expect(
    requests.filter((request) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)),
  ).toEqual([]);
  const authOrAdminRequests = requests.filter((request) => {
    const path = new URL(request.url).pathname;
    return path.startsWith('/api/auth') || path.startsWith('/admin') || path.startsWith('/login');
  });
  expect(authOrAdminRequests).toEqual([]);
});

test('AC2 opens the selected routine through the public link with every requested facet visible', async ({
  page,
}) => {
  await openDaily(page);
  await selectSix(page);

  const response = await saveAndWait(page);
  expect(response.status()).toBe(200);
  const result = (await response.json()) as { routine: { id: string } | null };
  expect(result.routine?.id).toBe(POST_RUN_ROUTINE_ID);

  const routineLink = page
    .getByRole('main')
    .getByRole('link', { name: POST_RUN_TITLE, exact: true });
  await expect(routineLink).toHaveAttribute('href', `/routines/${POST_RUN_ROUTINE_ID}`);
  await routineLink.click();

  await expect(page).toHaveURL(new RegExp(`/routines/${POST_RUN_ROUTINE_ID}$`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(POST_RUN_TITLE);
  await expect(page.getByRole('button', { name: /play video/i })).toBeVisible();

  const main = page.getByRole('main');
  await expect(main).toContainText(POST_RUN_CHANNEL);
  await expect(main).toContainText('10:16');
  await expect(main.getByText('Hamstrings', { exact: true })).toBeVisible();
  await expect(main.getByText('Stretching', { exact: true })).toBeVisible();
  await expect(main.getByText('Intermediate', { exact: true })).toBeVisible();
  await expect(main.getByText('Strap', { exact: true })).toBeVisible();
});

test('AC3 curates the admin general pool, rejects anonymous changes and audits an admin change', async ({
  page,
  request,
}) => {
  const draft = await insertAdminDraft();
  try {
    await signIn(page);
    const listResponse = await page.goto('/admin/routines');
    expect(listResponse?.status()).toBe(200);

    const poolItem = page
      .getByRole('listitem')
      .filter({ has: page.getByRole('link', { name: PUBLISHED_ROUTINE_TITLE, exact: true }) });
    await expect(poolItem).toContainText(/general pool/i);
    await expect(poolItem).toContainText(/yes|included|eligible/i);

    const draftItem = page
      .getByRole('listitem')
      .filter({ has: page.getByRole('link', { name: draft.title, exact: true }) });
    await expect(draftItem).toContainText(/general pool/i);
    await expect(draftItem).toContainText(/no|not included|not eligible/i);

    const detailResponse = await page.goto(`/admin/routines/${draft.id}`);
    expect(detailResponse?.status()).toBe(200);

    const checkbox = generalPoolCheckbox(page);
    await expect(checkbox).not.toBeChecked();
    const form = generalPoolForm(page);
    await expect(form).toBeVisible();
    const submit = generalPoolSubmit(page);
    await expect(submit).toBeVisible();

    const submission = await submissionFor(page, form, submit);
    const anonymous = await request.post(submission.url, {
      form: submission.fields,
      headers: { accept: 'text/html', origin: APP_ORIGIN },
      maxRedirects: 0,
    });
    expect(anonymous.status()).toBe(303);
    expect(anonymous.headers()['location'] ?? '').toContain('/admin/login');
    expect(await routinePoolState(draft.id)).toMatchObject({ general_daily: false, version: 1 });
    expect(await generalPoolAudit(draft.id)).toEqual([]);

    await page.reload();
    await expect(generalPoolCheckbox(page)).not.toBeChecked();
    await generalPoolCheckbox(page).check();

    const addResponsePromise = page.waitForResponse(
      (candidate) =>
        candidate.request().method() === 'POST' &&
        new URL(candidate.url()).pathname === `/admin/routines/${draft.id}`,
    );
    await generalPoolSubmit(page).click();
    expect((await addResponsePromise).status()).toBeLessThan(400);
    expect(await routinePoolState(draft.id)).toMatchObject({ general_daily: true, version: 2 });

    const addedEvents = await generalPoolAudit(draft.id);
    expect(addedEvents).toHaveLength(1);
    expect(addedEvents[0]).toMatchObject({
      action: 'routine.general_pool.updated',
      actor_user_id: await seededAdminId(),
    });
    const addedMetadata = addedEvents[0]?.metadata as Record<string, unknown>;
    expect(addedMetadata.routineId).toBe(draft.id);
    expect(Object.values(addedMetadata)).toContain(true);
    expect(Object.values(addedMetadata)).toContain(false);

    await page.reload();
    await expect(generalPoolCheckbox(page)).toBeChecked();
    await generalPoolCheckbox(page).uncheck();

    const removeResponsePromise = page.waitForResponse(
      (candidate) =>
        candidate.request().method() === 'POST' &&
        new URL(candidate.url()).pathname === `/admin/routines/${draft.id}`,
    );
    await generalPoolSubmit(page).click();
    expect((await removeResponsePromise).status()).toBeLessThan(400);
    expect(await routinePoolState(draft.id)).toMatchObject({ general_daily: false, version: 3 });
    expect(await generalPoolAudit(draft.id)).toHaveLength(2);
  } finally {
    await removeAdminDraft(draft.id);
  }
});

test('AC3 selects only a curated general-pool routine when no preferences are stored', async ({
  page,
}) => {
  await openDaily(page);

  const poolLink = page
    .getByRole('main')
    .getByRole('link', { name: /Morning Mobility Reset|Bedtime Wind-Down/ });
  await expect(poolLink).toBeVisible();

  const hrefs = await routineHrefs(page);
  expect(hrefs).toHaveLength(1);
  const selectedId = hrefs[0]?.split('/').at(-1) ?? '';
  expect(GENERAL_POOL_ROUTINE_IDS).toContain(selectedId);
});

test('AC4 keeps the stored routine for the same local date and revalidates it after unpublishing', async ({
  page,
}) => {
  const temporary = await insertDailyRoutine({
    title: `Daily Temporary ${uniqueToken()}`,
    channelName: `Daily Temporary Channel ${uniqueToken()}`,
  });
  try {
    await openDaily(page);
    await facetCheckbox(page, /channel/i, temporary.channelName).check();

    const response = await saveAndWait(page);
    expect(response.status()).toBe(200);
    const result = (await response.json()) as { routine: { id: string } | null };
    expect(result.routine?.id).toBe(temporary.routineId);

    const firstSelection = await readDailySelection(page);
    expect(firstSelection?.value).toMatchObject({
      date: LOCAL_DATE,
      routineId: temporary.routineId,
    });

    await page.reload();
    const reloadedSelection = await readDailySelection(page);
    expect(reloadedSelection?.value).toMatchObject({
      date: LOCAL_DATE,
      routineId: temporary.routineId,
    });
    await expect(
      page.getByRole('main').getByRole('link', { name: temporary.title, exact: true }),
    ).toHaveAttribute('href', `/routines/${temporary.routineId}`);

    await queryRows('UPDATE routines SET status = $2 WHERE id = $1', [
      temporary.routineId,
      'unpublished',
    ]);

    await page.reload();
    await expect(noMatchMessage(page)).toBeVisible();

    const selectionAfterUnpublish = await readDailySelection(page);
    expect(
      selectionAfterUnpublish === null ||
        selectionAfterUnpublish.value.routineId !== temporary.routineId,
    ).toBe(true);
    await expect(
      page.getByRole('main').getByRole('link', { name: temporary.title, exact: true }),
    ).toHaveCount(0);
  } finally {
    await removeDailyRoutine(temporary);
  }
});

test('daily discards a stored selection with a non-UUID routine id and loads a fresh routine', async ({
  page,
}) => {
  await fixLocalDate(page);
  await page.addInitScript(
    ({ key, storedSelection }) => {
      window.localStorage.setItem(key, storedSelection);
    },
    {
      key: DAILY_SELECTION_KEY,
      storedSelection: JSON.stringify({
        version: 1,
        value: {
          date: LOCAL_DATE,
          preferencesKey: JSON.stringify({
            body: [],
            discipline: [],
            level: [],
            equipment: [],
            duration: [],
            channel: [],
          }),
          routineId: 'not-a-uuid',
        },
      }),
    },
  );

  const dailyResponsePromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/daily' && response.request().method() === 'GET',
  );
  const navigation = await page.goto('/daily');
  expect(navigation?.status()).toBe(200);

  const dailyResponse = await dailyResponsePromise;
  expect(dailyResponse.status()).toBe(200);
  expect(new URL(dailyResponse.url()).searchParams.has('current')).toBe(false);

  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(
    page.getByRole('main').getByRole('link', { name: /Morning Mobility Reset|Bedtime Wind-Down/ }),
  ).toBeVisible();

  const selection = await readDailySelection(page);
  expect(GENERAL_POOL_ROUTINE_IDS).toContain(selection?.value.routineId);
});

test('AC5 changes preferences without retaining a violating routine or substituting the general pool', async ({
  page,
}) => {
  await openDaily(page);
  await selectSix(page);

  const firstResponse = await saveAndWait(page);
  expect(firstResponse.status()).toBe(200);
  const firstResult = (await firstResponse.json()) as { routine: { id: string } | null };
  expect(firstResult.routine?.id).toBe(POST_RUN_ROUTINE_ID);
  expect((await readDailySelection(page))?.value.routineId).toBe(POST_RUN_ROUTINE_ID);

  await page.reload();
  await selectMorningSix(page);
  const changedResponse = await saveAndWait(page);
  expect(changedResponse.status()).toBe(200);
  const changedResult = (await changedResponse.json()) as { routine: { id: string } | null };
  expect(changedResult.routine?.id).toBe(PUBLISHED_ROUTINE_ID);
  expect((await readDailySelection(page))?.value.routineId).toBe(PUBLISHED_ROUTINE_ID);

  await page.reload();
  await selectNoMatchSix(page);
  const noMatchResponse = await saveAndWait(page);
  expect(noMatchResponse.status()).toBe(200);
  const noMatchResult = (await noMatchResponse.json()) as { status: string; routine: unknown };
  expect(noMatchResult).toMatchObject({ status: 'no_match', routine: null });

  await expect(noMatchMessage(page)).toBeVisible();
  await expect(facetCheckbox(page, /body focus/i, 'Hamstrings')).toBeChecked();
  await expect(facetCheckbox(page, /discipline/i, 'Stretching')).toBeChecked();
  await expect(facetCheckbox(page, /channel/i, 'Free Flow Studio')).toBeChecked();
  expect(await readDailySelection(page)).toBeNull();

  await expect(
    page.getByRole('main').getByRole('link', { name: PUBLISHED_ROUTINE_TITLE, exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('main').getByRole('link', { name: 'Bedtime Wind-Down', exact: true }),
  ).toHaveCount(0);
});

test('AC6 blocked storage keeps the daily form, result and non-persistence notice usable', async ({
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

  await openDaily(page);
  await expect(nonPersistenceNotice(page)).toBeVisible();
  await expectAllFacetGroups(page);

  await selectSix(page);
  const response = await saveAndWait(page);
  expect(response.status()).toBe(200);
  await expect(
    page.getByRole('main').getByRole('link', { name: POST_RUN_TITLE, exact: true }),
  ).toBeVisible();
  await expect(nonPersistenceNotice(page)).toBeVisible();
});

test('AC6 full storage keeps the daily form, result and non-persistence notice usable', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = function () {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });

  await openDaily(page);
  await expect(nonPersistenceNotice(page)).toBeVisible();
  await expect(savePreferences(page)).toBeVisible();
  await expectAllFacetGroups(page);

  await selectSix(page);
  const response = await saveAndWait(page);
  expect(response.status()).toBe(200);
  await expect(
    page.getByRole('main').getByRole('link', { name: POST_RUN_TITLE, exact: true }),
  ).toBeVisible();
  await expect(nonPersistenceNotice(page)).toBeVisible();
});

test('a storage write failure after load keeps the daily flow working and discloses non-persistence', async ({
  page,
}) => {
  await openDaily(page);
  await expect(savePreferences(page)).toBeVisible();
  await expect(
    page.getByRole('main').getByRole('link', { name: /Morning Mobility Reset|Bedtime Wind-Down/ }),
  ).toBeVisible();
  await expect(nonPersistenceNotice(page)).toHaveCount(0);

  await page.evaluate(() => {
    Storage.prototype.setItem = function () {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });

  await selectSix(page);
  const response = await saveAndWait(page);
  expect(response.status()).toBe(200);
  await expect(
    page.getByRole('main').getByRole('link', { name: POST_RUN_TITLE, exact: true }),
  ).toBeVisible();
  await expect(nonPersistenceNotice(page)).toBeVisible();
});

test('AC6 daily page is keyboard operable, axe clean and fits a 375px viewport', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 375, height: 667 });
  await openDaily(page);

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);

  const overflowsHorizontally = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflowsHorizontally).toBe(false);

  const save = savePreferences(page);
  const saveBox = await save.boundingBox();
  expect(saveBox).not.toBeNull();
  expect(saveBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(saveBox?.height ?? 0).toBeGreaterThanOrEqual(44);

  const facetTarget = facetCheckbox(page, /body focus/i, 'Hamstrings');
  const facetTargetBox = await facetTarget.evaluate((element) => {
    const input = element as HTMLInputElement;
    const label = input.labels?.[0] ?? input.closest('label');
    const rect = label?.getBoundingClientRect();
    return rect ? { width: rect.width, height: rect.height } : null;
  });
  expect(facetTargetBox).not.toBeNull();
  expect(facetTargetBox?.height ?? 0).toBeGreaterThanOrEqual(44);

  await tabUntilFocused(page, save);
  await expect(save).toBeFocused();
  await expectVisibleFocus(save);
});

test('daily API rejects invalid dates and currents, ignores free text and returns no-store', async ({
  request,
}) => {
  const missingDate = await request.get('/api/daily');
  expect(missingDate.status()).toBe(400);

  const impossibleDate = await request.get('/api/daily?date=2026-02-30');
  expect(impossibleDate.status()).toBe(400);

  const invalidCurrent = await request.get(
    `/api/daily?date=${LOCAL_DATE}&current=not-a-current-routine`,
  );
  expect(invalidCurrent.status()).toBe(400);

  const valid = await request.get(`/api/daily?date=${LOCAL_DATE}`);
  expect(valid.status()).toBe(200);
  expect(valid.headers()['cache-control']).toMatch(/no-store/i);
  const validBody = (await valid.json()) as {
    status: string;
    date: string;
    routine: { id: string } | null;
  };
  expect(validBody).toMatchObject({ status: 'selected', date: LOCAL_DATE });
  expect(GENERAL_POOL_ROUTINE_IDS).toContain(validBody.routine?.id);

  const withFreeText = await request.get(
    `/api/daily?date=${LOCAL_DATE}&q=${encodeURIComponent('back pain')}`,
  );
  expect(withFreeText.status()).toBe(200);
  const freeTextBody = (await withFreeText.json()) as { routine: { id: string } | null };
  expect(freeTextBody.routine?.id).toBe(validBody.routine?.id);
});
