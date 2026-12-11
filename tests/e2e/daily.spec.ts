import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
  type Response,
} from '@playwright/test';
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
const HISTORY_KEY = 'freeflow:recommendation-history';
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

interface StoredHistory {
  version: number;
  entries: string[];
}

interface PreferenceSet {
  body: string[];
  discipline: string[];
  level: string[];
  equipment: string[];
  duration: string[];
  channel: string[];
}

interface DailyApiBody {
  status: string;
  date: string;
  preferencesKey: string;
  routine: { id: string } | null;
  candidates: { id: string; title: string }[];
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

async function fixLocalDateAt(page: Page, fixedTime: number): Promise<void> {
  await page.addInitScript((pinnedTime) => {
    const NativeDate = Date;
    globalThis.Date = new Proxy(NativeDate, {
      construct(target, args) {
        return Reflect.construct(target, args.length === 0 ? [pinnedTime] : args);
      },
      get(target, property, receiver) {
        if (property === 'now') {
          return () => pinnedTime;
        }
        return Reflect.get(target, property, receiver);
      },
    }) as DateConstructor;
  }, fixedTime);
}

async function fixLocalDate(page: Page): Promise<void> {
  await fixLocalDateAt(page, Date.UTC(2026, 4, 17, 12, 0, 0));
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

async function readRecommendationHistory(page: Page): Promise<StoredHistory | null> {
  const raw = await readStored(page, HISTORY_KEY);
  return raw === null ? null : (JSON.parse(raw) as StoredHistory);
}

async function openDaily(
  page: Page,
  fixedTime: number = Date.UTC(2026, 4, 17, 12, 0, 0),
): Promise<void> {
  await fixLocalDateAt(page, fixedTime);
  const response = await page.goto('/daily');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

async function openDailyWithResult(
  page: Page,
  fixedTime: number = Date.UTC(2026, 4, 17, 12, 0, 0),
): Promise<Response> {
  await fixLocalDateAt(page, fixedTime);
  const responsePromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/daily' && response.request().method() === 'GET',
  );
  const navigation = await page.goto('/daily');
  expect(navigation?.status()).toBe(200);
  const response = await responsePromise;
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  return response;
}

async function seedStorage(page: Page, entries: Record<string, string>): Promise<void> {
  await page.addInitScript((values) => {
    for (const [key, value] of Object.entries(values)) {
      window.localStorage.setItem(key, value);
    }
  }, entries);
}

function preferencesEnvelope(preferences: PreferenceSet): string {
  return JSON.stringify({ version: 1, value: preferences });
}

function selectionEnvelope(value: {
  date: string;
  preferencesKey: string;
  routineId: string;
}): string {
  return JSON.stringify({ version: 1, value });
}

function historyEnvelope(entries: string[]): string {
  return JSON.stringify({ version: 1, entries });
}

function emptyPreferences(): PreferenceSet {
  return { body: [], discipline: [], level: [], equipment: [], duration: [], channel: [] };
}

function channelPreferences(channelId: string): PreferenceSet {
  return { ...emptyPreferences(), channel: [channelId] };
}

function dailyParams(preferences: PreferenceSet, date: string): URLSearchParams {
  const params = new URLSearchParams();
  params.set('date', date);
  for (const field of [
    'body',
    'discipline',
    'level',
    'equipment',
    'duration',
    'channel',
  ] as const) {
    for (const value of preferences[field]) {
      params.append(field, value);
    }
  }
  return params;
}

async function fetchDailyBody(
  request: APIRequestContext,
  preferences: PreferenceSet,
  date: string,
): Promise<DailyApiBody> {
  const response = await request.get(`/api/daily?${dailyParams(preferences, date).toString()}`);
  expect(response.status()).toBe(200);
  return (await response.json()) as DailyApiBody;
}

async function fetchCandidateIds(
  request: APIRequestContext,
  preferences: PreferenceSet,
  date: string,
): Promise<string[]> {
  const body = await fetchDailyBody(request, preferences, date);
  expect(body.candidates).toBeDefined();
  expect(Array.isArray(body.candidates)).toBe(true);
  expect(body.candidates.length).toBeGreaterThanOrEqual(2);
  return body.candidates.map((candidate) => candidate.id);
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

async function insertChannel(displayName: string): Promise<string> {
  const channelId = randomUUID();
  await queryRows(
    'INSERT INTO channels (id, youtube_channel_id, display_name) VALUES ($1, $2, $3)',
    [channelId, `UC-${randomUUID()}`, displayName],
  );
  return channelId;
}

async function insertRoutineForChannel(
  channelId: string,
  input: {
    title: string;
    status?: 'draft' | 'published' | 'unpublished';
    sourceStatus?: 'available' | 'unavailable';
  },
): Promise<string> {
  const routineId = randomUUID();
  await queryRows(
    `INSERT INTO routines (
       id, youtube_video_id, channel_id, title, source_title, source_description,
       duration_seconds, status, source_status, classification
     ) VALUES ($1, $2, $3, $4, $5, $6, 616, $7, $8, 'clear')`,
    [
      routineId,
      `e2e${randomUUID().replaceAll('-', '').slice(0, 10)}`,
      channelId,
      input.title,
      `${input.title} Source`,
      'Synthetic daily e2e source',
      input.status ?? 'published',
      input.sourceStatus ?? 'available',
    ],
  );
  return routineId;
}

async function removeRoutinesAndChannel(routineIds: string[], channelId: string): Promise<void> {
  if (routineIds.length > 0) {
    await queryRows('DELETE FROM routine_tags WHERE routine_id = ANY($1::uuid[])', [routineIds]);
    await queryRows("DELETE FROM audit_events WHERE metadata->>'routineId' = ANY($1::text[])", [
      routineIds,
    ]);
    await queryRows('DELETE FROM routines WHERE id = ANY($1::uuid[])', [routineIds]);
  }
  await queryRows('DELETE FROM channels WHERE id = $1', [channelId]);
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

  const alternative = page.getByRole('button', { name: /show another routine/i });
  await expect(alternative).toBeVisible();
  await alternative.click();
  await expect(
    page.getByRole('main').getByRole('link', { name: POST_RUN_TITLE, exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /no different/i })).toBeVisible();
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

  const alternative = page.getByRole('button', { name: /show another routine/i });
  await expect(alternative).toBeVisible();
  await alternative.click();
  await expect(
    page.getByRole('main').getByRole('link', { name: POST_RUN_TITLE, exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /no different/i })).toBeVisible();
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

  const alternative = page.getByRole('button', { name: /show another routine/i });
  await expect(alternative).toBeVisible();
  const alternativeBox = await alternative.boundingBox();
  expect(alternativeBox).not.toBeNull();
  expect(alternativeBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(alternativeBox?.height ?? 0).toBeGreaterThanOrEqual(44);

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

test('AC1 an alternative replaces the stored routine and remains stable on reload', async ({
  page,
}) => {
  const token = uniqueToken();
  const channelName = `Daily Alternatives Channel ${token}`;
  const channelId = await insertChannel(channelName);
  const firstTitle = `Daily Alternative One ${token}`;
  const secondTitle = `Daily Alternative Two ${token}`;
  const firstId = await insertRoutineForChannel(channelId, { title: firstTitle });
  const secondId = await insertRoutineForChannel(channelId, { title: secondTitle });
  try {
    await openDailyWithResult(page);
    await facetCheckbox(page, /channel/i, channelName).check();
    const firstResponse = await saveAndWait(page);
    expect(firstResponse.status()).toBe(200);

    const firstSelection = await readDailySelection(page);
    expect(firstSelection?.value.date).toBe(LOCAL_DATE);
    const initialId = firstSelection?.value.routineId ?? '';
    expect([firstId, secondId]).toContain(initialId);
    const initialTitle = initialId === firstId ? firstTitle : secondTitle;
    await expect(
      page.getByRole('main').getByRole('link', { name: initialTitle, exact: true }),
    ).toHaveAttribute('href', `/routines/${initialId}`);

    const alternative = page.getByRole('button', { name: /show another routine/i });
    await expect(alternative).toBeVisible();
    const alternativeResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/daily' && response.request().method() === 'GET',
    );
    await alternative.click();
    const alternativeResponse = await alternativeResponsePromise;
    expect(alternativeResponse.status()).toBe(200);
    const alternativeUrl = new URL(alternativeResponse.url());
    expect(alternativeUrl.searchParams.has('current')).toBe(false);
    expect(alternativeUrl.searchParams.has('history')).toBe(false);

    const alternativeSelection = await readDailySelection(page);
    const alternativeId = alternativeSelection?.value.routineId ?? '';
    expect(alternativeId).not.toBe(initialId);
    expect([firstId, secondId]).toContain(alternativeId);
    const alternativeTitle = alternativeId === firstId ? firstTitle : secondTitle;
    await expect(
      page.getByRole('main').getByRole('link', { name: alternativeTitle, exact: true }),
    ).toHaveAttribute('href', `/routines/${alternativeId}`);
    await expect(
      page.getByRole('main').getByRole('link', { name: initialTitle, exact: true }),
    ).toHaveCount(0);
    await expect(page.getByRole('status')).toHaveCount(1);
    await expect(page.getByRole('status')).toHaveText(/./);

    const history = await readRecommendationHistory(page);
    expect(history?.version).toBe(1);
    expect(history?.entries[0]).toBe(alternativeId);
    expect(history?.entries).toContain(initialId);

    await page.reload();
    await expect(
      page.getByRole('main').getByRole('link', { name: alternativeTitle, exact: true }),
    ).toHaveAttribute('href', `/routines/${alternativeId}`);
    const reloadedSelection = await readDailySelection(page);
    expect(reloadedSelection?.value.routineId).toBe(alternativeId);
  } finally {
    await removeRoutinesAndChannel([firstId, secondId], channelId);
  }
});

test('AC2 excludes recent history inside the 30-entry window and selects a fresh candidate', async ({
  page,
  request,
}) => {
  const token = uniqueToken();
  const channelName = `Daily History Window ${token}`;
  const channelId = await insertChannel(channelName);
  const titles = [
    `Daily History One ${token}`,
    `Daily History Two ${token}`,
    `Daily History Three ${token}`,
  ];
  const routineIds: string[] = [];
  for (const title of titles) {
    routineIds.push(await insertRoutineForChannel(channelId, { title }));
  }
  try {
    const candidateIds = await fetchCandidateIds(
      request,
      channelPreferences(channelId),
      LOCAL_DATE,
    );
    const [firstId, secondId, thirdId] = candidateIds;
    const fillers = Array.from({ length: 28 }, () => randomUUID());
    const history = [firstId, ...fillers, secondId];
    const titleById = new Map(routineIds.map((id, index) => [id, titles[index]]));

    await seedStorage(page, {
      [PREFERENCES_KEY]: preferencesEnvelope(channelPreferences(channelId)),
      [HISTORY_KEY]: historyEnvelope(history),
    });
    await openDailyWithResult(page);

    await expect(
      page.getByRole('main').getByRole('link', { name: titleById.get(thirdId), exact: true }),
    ).toHaveAttribute('href', `/routines/${thirdId}`);
    const selection = await readDailySelection(page);
    expect(selection?.value.routineId).toBe(thirdId);
  } finally {
    await removeRoutinesAndChannel(routineIds, channelId);
  }
});

test('AC2 ignores a history entry beyond the 30-entry window', async ({ page, request }) => {
  const token = uniqueToken();
  const channelName = `Daily History Beyond ${token}`;
  const channelId = await insertChannel(channelName);
  const firstTitle = `Daily Beyond One ${token}`;
  const secondTitle = `Daily Beyond Two ${token}`;
  const firstId = await insertRoutineForChannel(channelId, { title: firstTitle });
  const secondId = await insertRoutineForChannel(channelId, { title: secondTitle });
  try {
    const candidateIds = await fetchCandidateIds(
      request,
      channelPreferences(channelId),
      LOCAL_DATE,
    );
    const [firstCandidateId] = candidateIds;
    const fillers = Array.from({ length: 30 }, () => randomUUID());
    const history = [...fillers, firstCandidateId];
    const titleById = new Map([
      [firstId, firstTitle],
      [secondId, secondTitle],
    ]);

    await seedStorage(page, {
      [PREFERENCES_KEY]: preferencesEnvelope(channelPreferences(channelId)),
      [HISTORY_KEY]: historyEnvelope(history),
    });
    await openDailyWithResult(page);

    await expect(
      page.getByRole('main').getByRole('link', {
        name: titleById.get(firstCandidateId),
        exact: true,
      }),
    ).toHaveAttribute('href', `/routines/${firstCandidateId}`);
    const selection = await readDailySelection(page);
    expect(selection?.value.routineId).toBe(firstCandidateId);
  } finally {
    await removeRoutinesAndChannel([firstId, secondId], channelId);
  }
});

test('AC2 reuses a recent routine when every candidate is in history', async ({
  page,
  request,
}) => {
  const token = uniqueToken();
  const channelName = `Daily History Exhausted ${token}`;
  const channelId = await insertChannel(channelName);
  const firstTitle = `Daily Exhausted One ${token}`;
  const secondTitle = `Daily Exhausted Two ${token}`;
  const firstId = await insertRoutineForChannel(channelId, { title: firstTitle });
  const secondId = await insertRoutineForChannel(channelId, { title: secondTitle });
  try {
    const candidateIds = await fetchCandidateIds(
      request,
      channelPreferences(channelId),
      LOCAL_DATE,
    );
    const [firstCandidateId, secondCandidateId] = candidateIds;
    const fillers = Array.from({ length: 28 }, () => randomUUID());
    const history = [firstCandidateId, secondCandidateId, ...fillers];
    const titleById = new Map([
      [firstId, firstTitle],
      [secondId, secondTitle],
    ]);

    await seedStorage(page, {
      [PREFERENCES_KEY]: preferencesEnvelope(channelPreferences(channelId)),
      [HISTORY_KEY]: historyEnvelope(history),
    });
    await openDailyWithResult(page);

    await expect(
      page.getByRole('main').getByRole('link', {
        name: titleById.get(firstCandidateId),
        exact: true,
      }),
    ).toHaveAttribute('href', `/routines/${firstCandidateId}`);
    expect(await routineHrefs(page)).toHaveLength(1);
    const selection = await readDailySelection(page);
    expect(selection?.value.routineId).toBe(firstCandidateId);
  } finally {
    await removeRoutinesAndChannel([firstId, secondId], channelId);
  }
});

test('AC3 keeps the only routine and announces that no different match exists', async ({
  page,
}) => {
  const token = uniqueToken();
  const channelName = `Daily Single Match ${token}`;
  const channelId = await insertChannel(channelName);
  const routineTitle = `Daily Single Routine ${token}`;
  const routineId = await insertRoutineForChannel(channelId, { title: routineTitle });
  try {
    await seedStorage(page, {
      [PREFERENCES_KEY]: preferencesEnvelope(channelPreferences(channelId)),
    });
    await openDailyWithResult(page);

    const routineLink = page.getByRole('main').getByRole('link', {
      name: routineTitle,
      exact: true,
    });
    await expect(routineLink).toHaveAttribute('href', `/routines/${routineId}`);
    const selectionBefore = await readDailySelection(page);
    expect(selectionBefore?.value.routineId).toBe(routineId);

    const alternative = page.getByRole('button', { name: /show another routine/i });
    const alternativeResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/daily' && response.request().method() === 'GET',
    );
    await alternative.click();
    await alternativeResponsePromise;

    await expect(routineLink).toHaveAttribute('href', `/routines/${routineId}`);
    await expect(page.getByRole('status').filter({ hasText: /no different/i })).toBeVisible();
    const selectionAfter = await readDailySelection(page);
    expect(selectionAfter?.value.routineId).toBe(routineId);
  } finally {
    await removeRoutinesAndChannel([routineId], channelId);
  }
});

test('AC3 shows no-match recovery, clears the stored selection and focuses preferences', async ({
  page,
  request,
}) => {
  const token = uniqueToken();
  const channelName = `Daily No Match ${token}`;
  const channelId = await insertChannel(channelName);
  const requestedPreferences = channelPreferences(channelId);
  const daily = await fetchDailyBody(request, requestedPreferences, LOCAL_DATE);
  expect(daily.status).toBe('no_match');
  try {
    await seedStorage(page, {
      [PREFERENCES_KEY]: preferencesEnvelope(requestedPreferences),
      [DAILY_SELECTION_KEY]: selectionEnvelope({
        date: LOCAL_DATE,
        preferencesKey: daily.preferencesKey,
        routineId: PUBLISHED_ROUTINE_ID,
      }),
    });
    await openDailyWithResult(page);

    await expect(noMatchMessage(page)).toBeVisible();
    await expect(facetCheckbox(page, /channel/i, channelName)).toBeChecked();
    expect(await readDailySelection(page)).toBeNull();
    expect(await routineHrefs(page)).toEqual([]);

    const adjust = page.getByRole('button', { name: /adjust preferences/i });
    await expect(adjust).toBeVisible();
    await adjust.click();
    const preferencesRegion = page.getByRole('form', { name: /daily preferences/i });
    expect(
      await preferencesRegion.evaluate((element) => element.contains(document.activeElement)),
    ).toBe(true);
  } finally {
    await removeRoutinesAndChannel([], channelId);
  }
});

test.describe('AC4 local date changes', () => {
  test.use({ timezoneId: 'America/New_York' });

  test('AC4 does not reuse a stored selection from the previous local day', async ({
    page,
    request,
  }) => {
    const currentDate = '2026-05-18';
    const previousDate = '2026-05-17';
    const requestedPreferences = emptyPreferences();
    const daily = await fetchDailyBody(request, requestedPreferences, currentDate);
    const oldRoutineId = daily.routine?.id ?? '';
    const otherRoutineId = GENERAL_POOL_ROUTINE_IDS.find((id) => id !== oldRoutineId) ?? '';
    const otherTitle =
      otherRoutineId === PUBLISHED_ROUTINE_ID ? PUBLISHED_ROUTINE_TITLE : 'Bedtime Wind-Down';

    await seedStorage(page, {
      [PREFERENCES_KEY]: preferencesEnvelope(requestedPreferences),
      [DAILY_SELECTION_KEY]: selectionEnvelope({
        date: previousDate,
        preferencesKey: daily.preferencesKey,
        routineId: oldRoutineId,
      }),
      [HISTORY_KEY]: historyEnvelope([oldRoutineId]),
    });
    await openDailyWithResult(page, Date.UTC(2026, 4, 18, 12, 0, 0));

    const selection = await readDailySelection(page);
    expect(selection?.value.date).toBe(currentDate);
    expect(selection?.value.routineId).toBe(otherRoutineId);
    expect(selection?.value.routineId).not.toBe(oldRoutineId);
    await expect(
      page.getByRole('main').getByRole('link', { name: otherTitle, exact: true }),
    ).toHaveAttribute('href', `/routines/${otherRoutineId}`);
    expect(await routineHrefs(page)).not.toContain(`/routines/${oldRoutineId}`);
  });

  test('AC4 replaces a stored selection that violates the current preferences', async ({
    page,
    request,
  }) => {
    const token = uniqueToken();
    const channelName = `Daily Violating Selection ${token}`;
    const channelId = await insertChannel(channelName);
    const firstTitle = `Daily Current Selection One ${token}`;
    const secondTitle = `Daily Current Selection Two ${token}`;
    const firstId = await insertRoutineForChannel(channelId, { title: firstTitle });
    const secondId = await insertRoutineForChannel(channelId, { title: secondTitle });
    try {
      const requestedPreferences = channelPreferences(channelId);
      const daily = await fetchDailyBody(request, requestedPreferences, LOCAL_DATE);
      expect(daily.status).toBe('selected');
      const serverChoiceId = daily.routine?.id ?? '';
      const replacementId = [firstId, secondId].find((id) => id !== serverChoiceId) ?? '';
      const replacementTitle = replacementId === firstId ? firstTitle : secondTitle;

      await seedStorage(page, {
        [PREFERENCES_KEY]: preferencesEnvelope(requestedPreferences),
        [DAILY_SELECTION_KEY]: selectionEnvelope({
          date: LOCAL_DATE,
          preferencesKey:
            '{"body":["upper-body"],"discipline":[],"level":[],"equipment":[],"duration":[],"channel":[]}',
          routineId: PUBLISHED_ROUTINE_ID,
        }),
        [HISTORY_KEY]: historyEnvelope([serverChoiceId]),
      });
      await openDailyWithResult(page);

      await expect(
        page.getByRole('main').getByRole('link', { name: replacementTitle, exact: true }),
      ).toHaveAttribute('href', `/routines/${replacementId}`);
      const selection = await readDailySelection(page);
      expect(selection?.value.routineId).toBe(replacementId);
      expect(selection?.value.preferencesKey).toBe(daily.preferencesKey);
    } finally {
      await removeRoutinesAndChannel([firstId, secondId], channelId);
    }
  });
});

test('AC5 revalidates an unavailable stored routine and selects using the history rule', async ({
  page,
  request,
}) => {
  const token = uniqueToken();
  const channelName = `Daily Revalidation History ${token}`;
  const channelId = await insertChannel(channelName);
  const titles = [
    `Daily Revalidation One ${token}`,
    `Daily Revalidation Two ${token}`,
    `Daily Revalidation Three ${token}`,
  ];
  const routineIds: string[] = [];
  for (const title of titles) {
    routineIds.push(await insertRoutineForChannel(channelId, { title }));
  }
  try {
    const requestedPreferences = channelPreferences(channelId);
    const candidateIds = await fetchCandidateIds(request, requestedPreferences, LOCAL_DATE);
    const [storedId, recentId, alternativeId] = candidateIds;
    const daily = await fetchDailyBody(request, requestedPreferences, LOCAL_DATE);
    const titleById = new Map(routineIds.map((id, index) => [id, titles[index]]));

    await seedStorage(page, {
      [PREFERENCES_KEY]: preferencesEnvelope(requestedPreferences),
      [DAILY_SELECTION_KEY]: selectionEnvelope({
        date: LOCAL_DATE,
        preferencesKey: daily.preferencesKey,
        routineId: storedId,
      }),
      [HISTORY_KEY]: historyEnvelope([recentId]),
    });
    await openDailyWithResult(page);

    await expect(
      page.getByRole('main').getByRole('link', { name: titleById.get(storedId), exact: true }),
    ).toHaveAttribute('href', `/routines/${storedId}`);

    await queryRows('UPDATE routines SET source_status = $2 WHERE id = $1', [
      storedId,
      'unavailable',
    ]);
    const reloadResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/daily' && response.request().method() === 'GET',
    );
    await page.reload();
    await reloadResponsePromise;

    const selection = await readDailySelection(page);
    expect(selection?.value.routineId).toBe(alternativeId);
    await expect(
      page.getByRole('main').getByRole('link', {
        name: titleById.get(alternativeId),
        exact: true,
      }),
    ).toHaveAttribute('href', `/routines/${alternativeId}`);
    await expect(
      page.getByRole('main').getByRole('link', { name: titleById.get(storedId), exact: true }),
    ).toHaveCount(0);
    expect(await routineHrefs(page)).not.toContain(`/routines/${storedId}`);
  } finally {
    await removeRoutinesAndChannel(routineIds, channelId);
  }
});

test('AC6 keeps focus on the alternative control after selecting a different routine', async ({
  page,
}) => {
  const token = uniqueToken();
  const channelName = `Daily Alternative Focus ${token}`;
  const channelId = await insertChannel(channelName);
  const firstId = await insertRoutineForChannel(channelId, { title: `Daily Focus One ${token}` });
  const secondId = await insertRoutineForChannel(channelId, { title: `Daily Focus Two ${token}` });
  try {
    await openDailyWithResult(page);
    await facetCheckbox(page, /channel/i, channelName).check();
    const saveResponse = await saveAndWait(page);
    expect(saveResponse.status()).toBe(200);

    const alternative = page.getByRole('button', { name: /show another routine/i });
    await expect(alternative).toBeVisible();
    await alternative.focus();
    const alternativeResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/daily' && response.request().method() === 'GET',
    );
    await page.keyboard.press('Enter');
    await alternativeResponsePromise;
    await expect(alternative).toBeFocused();
    const selection = await readDailySelection(page);
    expect([firstId, secondId]).toContain(selection?.value.routineId);
  } finally {
    await removeRoutinesAndChannel([firstId, secondId], channelId);
  }
});

test('AC6 recovers from a failed daily request with a retry action and keeps focus off the body', async ({
  page,
}) => {
  let failed = false;
  await page.route('**/api/daily**', async (route) => {
    if (!failed) {
      failed = true;
      await route.fulfill({ status: 503, body: '' });
      return;
    }
    await route.continue();
  });
  try {
    await openDaily(page);
    await expect(page.getByRole('alert')).toBeVisible();
    const retry = page.getByRole('button', { name: /try again|retry/i });
    await expect(retry).toBeVisible();
    await retry.click();
    await expect(
      page
        .getByRole('main')
        .getByRole('link', { name: /Morning Mobility Reset|Bedtime Wind-Down/ }),
    ).toBeVisible();
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
  } finally {
    await page.unroute('**/api/daily**');
  }
});

test('AC6 keeps history out of every request while using alternatives', async ({ page }) => {
  const token = uniqueToken();
  const channelName = `Daily History Privacy ${token}`;
  const channelId = await insertChannel(channelName);
  const firstId = await insertRoutineForChannel(channelId, { title: `Daily Privacy One ${token}` });
  const secondId = await insertRoutineForChannel(channelId, {
    title: `Daily Privacy Two ${token}`,
  });
  const historyIds = [randomUUID(), randomUUID()];
  try {
    await seedStorage(page, {
      [PREFERENCES_KEY]: preferencesEnvelope(channelPreferences(channelId)),
      [HISTORY_KEY]: historyEnvelope(historyIds),
    });
    const requests: { url: string; body: string | null }[] = [];
    page.on('request', (request) =>
      requests.push({ url: request.url(), body: request.postData() }),
    );

    await openDailyWithResult(page);
    const alternative = page.getByRole('button', { name: /show another routine/i });
    await expect(alternative).toBeVisible();
    const alternativeResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/daily' && response.request().method() === 'GET',
    );
    await alternative.click();
    await alternativeResponsePromise;

    expect(requests.some((request) => new URL(request.url).pathname === '/api/daily')).toBe(true);
    for (const request of requests) {
      expect(request.url).not.toContain(HISTORY_KEY);
      for (const id of historyIds) {
        expect(request.url).not.toContain(id);
        if (request.body !== null) {
          expect(request.body).not.toContain(id);
        }
      }
      if (request.body !== null) {
        expect(request.body).not.toContain(HISTORY_KEY);
      }
    }
  } finally {
    await removeRoutinesAndChannel([firstId, secondId], channelId);
  }
});

test('AC3 no-match preferences recovery fits the mobile layout and is axe clean', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 375, height: 667 });
  const token = uniqueToken();
  const channelName = `Daily Mobile No Match ${token}`;
  const channelId = await insertChannel(channelName);
  try {
    await seedStorage(page, {
      [PREFERENCES_KEY]: preferencesEnvelope(channelPreferences(channelId)),
    });
    await openDailyWithResult(page);
    await expect(noMatchMessage(page)).toBeVisible();

    const adjust = page.getByRole('button', { name: /adjust preferences/i });
    await expect(adjust).toBeVisible();
    const adjustBox = await adjust.boundingBox();
    expect(adjustBox).not.toBeNull();
    expect(adjustBox?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(adjustBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);

    const overflowsHorizontally = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflowsHorizontally).toBe(false);
  } finally {
    await removeRoutinesAndChannel([], channelId);
  }
});

test('AC1 show another routine uses saved preferences and keeps the chosen alternative after reload', async ({
  page,
}) => {
  const token = uniqueToken();
  const savedChannelName = `Daily Saved Preferences ${token}`;
  const unsavedChannelName = `Daily Unsaved Preferences ${token}`;
  const savedChannelId = await insertChannel(savedChannelName);
  const unsavedChannelId = await insertChannel(unsavedChannelName);
  const firstSavedTitle = `Daily Saved One ${token}`;
  const secondSavedTitle = `Daily Saved Two ${token}`;
  const firstUnsavedTitle = `Daily Unsaved One ${token}`;
  const secondUnsavedTitle = `Daily Unsaved Two ${token}`;
  const firstSavedId = await insertRoutineForChannel(savedChannelId, { title: firstSavedTitle });
  const secondSavedId = await insertRoutineForChannel(savedChannelId, { title: secondSavedTitle });
  const firstUnsavedId = await insertRoutineForChannel(unsavedChannelId, {
    title: firstUnsavedTitle,
  });
  const secondUnsavedId = await insertRoutineForChannel(unsavedChannelId, {
    title: secondUnsavedTitle,
  });
  const titleById = new Map([
    [firstSavedId, firstSavedTitle],
    [secondSavedId, secondSavedTitle],
    [firstUnsavedId, firstUnsavedTitle],
    [secondUnsavedId, secondUnsavedTitle],
  ]);

  try {
    await openDailyWithResult(page);
    await facetCheckbox(page, /channel/i, savedChannelName).check();
    const saveResponse = await saveAndWait(page);
    expect(saveResponse.status()).toBe(200);
    const savedResult = (await saveResponse.json()) as {
      routine: { id: string } | null;
      preferencesKey: string;
    };
    const savedPreferencesKey = savedResult.preferencesKey;
    const initialId = savedResult.routine?.id ?? '';
    expect([firstSavedId, secondSavedId]).toContain(initialId);
    const initialTitle = titleById.get(initialId) ?? '';
    await expect(
      page.getByRole('main').getByRole('link', { name: initialTitle, exact: true }),
    ).toHaveAttribute('href', `/routines/${initialId}`);

    const savedPreferencesRaw = await readStored(page, PREFERENCES_KEY);
    expect(savedPreferencesRaw).toBe(preferencesEnvelope(channelPreferences(savedChannelId)));
    expect((await readDailySelection(page))?.value).toMatchObject({
      date: LOCAL_DATE,
      preferencesKey: savedPreferencesKey,
      routineId: initialId,
    });

    await facetCheckbox(page, /channel/i, savedChannelName).uncheck();
    await facetCheckbox(page, /channel/i, unsavedChannelName).check();

    const alternative = page.getByRole('button', { name: /show another routine/i });
    await expect(alternative).toBeVisible();
    const alternativeResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/daily' && response.request().method() === 'GET',
    );
    await alternative.click();
    const alternativeResponse = await alternativeResponsePromise;
    expect(alternativeResponse.status()).toBe(200);
    await expect(page.getByRole('status')).toHaveText(/showing another/i);
    await expect(
      page.getByRole('main').getByRole('link', { name: initialTitle, exact: true }),
    ).toHaveCount(0);

    const alternativeSelection = await readDailySelection(page);
    const alternativeId = alternativeSelection?.value.routineId ?? '';
    expect(alternativeId).not.toBe(initialId);
    expect(alternativeSelection?.value.preferencesKey).toBe(savedPreferencesKey);
    expect(titleById.has(alternativeId)).toBe(true);
    const alternativeTitle = titleById.get(alternativeId) ?? '';
    await expect(
      page.getByRole('main').getByRole('link', { name: alternativeTitle, exact: true }),
    ).toHaveAttribute('href', `/routines/${alternativeId}`);

    const reloadResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/daily' && response.request().method() === 'GET',
    );
    await page.reload();
    await reloadResponsePromise;
    await expect(page.getByRole('main').locator('a[href^="/routines/"]').first()).toBeVisible();

    const reloadedSelection = await readDailySelection(page);
    expect(reloadedSelection?.value.routineId).toBe(alternativeId);
    await expect(
      page.getByRole('main').getByRole('link', { name: alternativeTitle, exact: true }),
    ).toHaveAttribute('href', `/routines/${alternativeId}`);
    expect(reloadedSelection?.value.preferencesKey).toBe(savedPreferencesKey);
    expect(reloadedSelection?.value.date).toBe(LOCAL_DATE);
    expect(await readStored(page, PREFERENCES_KEY)).toBe(savedPreferencesRaw);
  } finally {
    await removeRoutinesAndChannel([firstSavedId, secondSavedId], savedChannelId);
    await removeRoutinesAndChannel([firstUnsavedId, secondUnsavedId], unsavedChannelId);
  }
});

test('AC1 recovers a deleted stored selection, prunes stale history and keeps the replacement stable on reload', async ({
  page,
  request,
}) => {
  const token = uniqueToken();
  const channelName = `Daily Deleted Recovery ${token}`;
  const channelId = await insertChannel(channelName);
  const deleted = await insertDailyRoutine({
    title: `Daily Deleted Selection ${token}`,
    channelName: `Daily Deleted Selection Channel ${token}`,
  });
  const firstTitle = `Daily Recovery One ${token}`;
  const secondTitle = `Daily Recovery Two ${token}`;
  const firstId = await insertRoutineForChannel(channelId, { title: firstTitle });
  const secondId = await insertRoutineForChannel(channelId, { title: secondTitle });
  const titleById = new Map([
    [firstId, firstTitle],
    [secondId, secondTitle],
  ]);

  try {
    await removeDailyRoutine(deleted);

    const requestedPreferences = channelPreferences(channelId);
    const daily = await fetchDailyBody(request, requestedPreferences, LOCAL_DATE);
    expect(daily.status).toBe('selected');
    const candidateIds = daily.candidates.map((candidate) => candidate.id);
    expect(candidateIds).toHaveLength(2);
    expect([...candidateIds].sort()).toEqual([firstId, secondId].sort());

    const validHistoryId = candidateIds[0];
    const replacementId = candidateIds[1];
    const replacementTitle = titleById.get(replacementId) ?? '';

    await seedStorage(page, {
      [PREFERENCES_KEY]: preferencesEnvelope(requestedPreferences),
      [DAILY_SELECTION_KEY]: selectionEnvelope({
        date: LOCAL_DATE,
        preferencesKey: daily.preferencesKey,
        routineId: deleted.routineId,
      }),
      [HISTORY_KEY]: historyEnvelope([deleted.routineId, validHistoryId]),
    });
    await openDailyWithResult(page);

    await expect(
      page.getByRole('main').getByRole('link', { name: replacementTitle, exact: true }),
    ).toHaveAttribute('href', `/routines/${replacementId}`);
    expect(await routineHrefs(page)).not.toContain(`/routines/${deleted.routineId}`);

    const selection = await readDailySelection(page);
    expect(selection?.value).toEqual({
      date: LOCAL_DATE,
      preferencesKey: daily.preferencesKey,
      routineId: replacementId,
    });

    expect((await readRecommendationHistory(page))?.entries).toEqual([
      replacementId,
      validHistoryId,
    ]);

    const reloadResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/daily' && response.request().method() === 'GET',
    );
    await page.reload();
    await reloadResponsePromise;

    await expect(
      page.getByRole('main').getByRole('link', { name: replacementTitle, exact: true }),
    ).toHaveAttribute('href', `/routines/${replacementId}`);
    expect((await readDailySelection(page))?.value.routineId).toBe(replacementId);
    expect((await readRecommendationHistory(page))?.entries).toEqual([
      replacementId,
      validHistoryId,
    ]);
  } finally {
    await removeRoutinesAndChannel([firstId, secondId], channelId);
    await removeDailyRoutine(deleted);
  }
});

test('AC2 shows no-match recovery after discarding a deleted routine and is keyboard operable and axe clean', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const token = uniqueToken();
  const channelName = `Daily No Match Recovery ${token}`;
  const channelId = await insertChannel(channelName);
  const deleted = await insertDailyRoutine({
    title: `Daily No Match Deleted ${token}`,
    channelName: `Daily No Match Deleted Channel ${token}`,
  });

  try {
    await removeDailyRoutine(deleted);

    const requestedPreferences = channelPreferences(channelId);
    const daily = await fetchDailyBody(request, requestedPreferences, LOCAL_DATE);
    expect(daily.status).toBe('no_match');
    expect(daily.candidates).toEqual([]);

    await seedStorage(page, {
      [PREFERENCES_KEY]: preferencesEnvelope(requestedPreferences),
      [DAILY_SELECTION_KEY]: selectionEnvelope({
        date: LOCAL_DATE,
        preferencesKey: daily.preferencesKey,
        routineId: deleted.routineId,
      }),
      [HISTORY_KEY]: historyEnvelope([deleted.routineId]),
    });
    await openDailyWithResult(page);

    await expect(
      page.getByRole('status').filter({ hasText: /no routine matches these preferences/i }),
    ).toBeVisible();
    const adjust = page.getByRole('button', { name: /adjust preferences/i });
    await expect(adjust).toBeVisible();
    expect(await readDailySelection(page)).toBeNull();
    expect(await routineHrefs(page)).toEqual([]);
    expect((await readRecommendationHistory(page))?.entries).toEqual([]);

    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);

    await tabUntilFocused(page, adjust);
    await expect(adjust).toBeFocused();
    await expectVisibleFocus(adjust);
    await page.keyboard.press('Enter');
    const preferencesRegion = page.getByRole('form', { name: /daily preferences/i });
    expect(
      await preferencesRegion.evaluate((element) => element.contains(document.activeElement)),
    ).toBe(true);
  } finally {
    await removeRoutinesAndChannel([], channelId);
    await removeDailyRoutine(deleted);
  }
});

test('AC3 keeps the stored selection and history through a 503 and retries with the keyboard', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const token = uniqueToken();
  const channelName = `Daily Service Failure ${token}`;
  const channelId = await insertChannel(channelName);
  const routineTitle = `Daily Service Failure Routine ${token}`;
  const routineId = await insertRoutineForChannel(channelId, { title: routineTitle });
  const staleHistoryId = randomUUID();
  let failed = false;
  await page.route('**/api/daily**', async (route) => {
    if (!failed) {
      failed = true;
      await route.fulfill({ status: 503, body: '' });
      return;
    }
    await route.continue();
  });

  try {
    const requestedPreferences = channelPreferences(channelId);
    const daily = await fetchDailyBody(request, requestedPreferences, LOCAL_DATE);
    expect(daily.status).toBe('selected');
    expect(daily.routine?.id).toBe(routineId);

    await seedStorage(page, {
      [PREFERENCES_KEY]: preferencesEnvelope(requestedPreferences),
      [DAILY_SELECTION_KEY]: selectionEnvelope({
        date: LOCAL_DATE,
        preferencesKey: daily.preferencesKey,
        routineId,
      }),
      [HISTORY_KEY]: historyEnvelope([staleHistoryId]),
    });

    const failureResponse = await openDailyWithResult(page);
    expect(failureResponse.status()).toBe(503);
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('alert')).toContainText(/could not be loaded/i);
    const retry = page.getByRole('button', { name: /try again|retry/i });
    await expect(retry).toBeVisible();
    expect((await readDailySelection(page))?.value).toEqual({
      date: LOCAL_DATE,
      preferencesKey: daily.preferencesKey,
      routineId,
    });
    expect((await readRecommendationHistory(page))?.entries).toEqual([staleHistoryId]);

    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);

    await tabUntilFocused(page, retry);
    await expect(retry).toBeFocused();
    await expectVisibleFocus(retry);
    const retryResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/daily' && response.request().method() === 'GET',
    );
    await page.keyboard.press('Enter');
    const retryResponse = await retryResponsePromise;
    expect(retryResponse.status()).toBe(200);

    await expect(
      page.getByRole('main').getByRole('link', { name: routineTitle, exact: true }),
    ).toHaveAttribute('href', `/routines/${routineId}`);
    expect((await readDailySelection(page))?.value.routineId).toBe(routineId);
    expect((await readRecommendationHistory(page))?.entries).toEqual([routineId]);
  } finally {
    await page.unroute('**/api/daily**');
    await removeRoutinesAndChannel([routineId], channelId);
  }
});
