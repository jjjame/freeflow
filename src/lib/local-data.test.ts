import { describe, expect, it } from 'vitest';
import {
  PUBLISHED_ROUTINE_CHANNEL,
  PUBLISHED_ROUTINE_ID,
  PUBLISHED_ROUTINE_TITLE,
} from './catalog-fixture';
import {
  LOCAL_DATA_PREFIX,
  SAFE_PREFERENCES,
  createLocalStore,
  getLocalStore,
  type FavouriteSnapshot,
  type VisitorPreferences,
} from './local-data';

const FAVOURITES_KEY = 'freeflow:favourites';
const PREFERENCES_KEY = 'freeflow:preferences';
const DAILY_SELECTION_KEY = 'freeflow:daily-selection';
const HISTORY_KEY = 'freeflow:recommendation-history';

const PUBLISHED: FavouriteSnapshot = {
  id: PUBLISHED_ROUTINE_ID,
  title: PUBLISHED_ROUTINE_TITLE,
  channel: PUBLISHED_ROUTINE_CHANNEL,
};

const SECOND: FavouriteSnapshot = {
  id: 'synthetic-second-routine',
  title: 'Synthetic Second Routine',
  channel: 'Synthetic Second Channel',
};

const PREFERENCES: VisitorPreferences = {
  body: ['full-body'],
  discipline: ['yoga'],
  level: ['beginner'],
  equipment: ['mat'],
  duration: ['10-20'],
  channel: [],
};

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const values = new Map(Object.entries(initial));
  return {
    get length() {
      return values.size;
    },
    clear() {
      values.clear();
    },
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(values.keys())[index] ?? null;
    },
    removeItem(key: string) {
      values.delete(key);
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
  };
}

function storageThatThrowsOnAccess(): Storage {
  const fail = (): never => {
    throw new DOMException('blocked', 'SecurityError');
  };
  return {
    get length(): number {
      return fail();
    },
    clear() {
      fail();
    },
    getItem() {
      return fail();
    },
    key() {
      return fail();
    },
    removeItem() {
      fail();
    },
    setItem() {
      fail();
    },
  };
}

function storageThatThrowsOnWrite(initial: Record<string, string> = {}): Storage {
  const values = new Map(Object.entries(initial));
  return {
    get length() {
      return values.size;
    },
    clear() {
      values.clear();
    },
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(values.keys())[index] ?? null;
    },
    removeItem(key: string) {
      values.delete(key);
    },
    setItem() {
      throw new DOMException('full', 'QuotaExceededError');
    },
  };
}

function parsedFavourites(storage: Storage) {
  return JSON.parse(storage.getItem(FAVOURITES_KEY) ?? 'null') as {
    version?: unknown;
    entries?: FavouriteSnapshot[];
  };
}

function parsedPreferences(storage: Storage) {
  return JSON.parse(storage.getItem(PREFERENCES_KEY) ?? 'null') as {
    version?: unknown;
    value?: unknown;
  };
}

function parsedDailySelection(storage: Storage) {
  return JSON.parse(storage.getItem(DAILY_SELECTION_KEY) ?? 'null') as {
    version?: unknown;
    value?: unknown;
  };
}

function parsedHistory(storage: Storage) {
  return JSON.parse(storage.getItem(HISTORY_KEY) ?? 'null') as {
    version?: unknown;
    entries?: string[];
  };
}

const discardedFavouriteValues: [string, string][] = [
  ['malformed JSON', '{'],
  ['a null value', 'null'],
  ['a JSON array', '[]'],
  ['a missing version', JSON.stringify({ entries: [PUBLISHED] })],
  ['an unsupported version', JSON.stringify({ version: 2, entries: [PUBLISHED] })],
  ['a string version', JSON.stringify({ version: '1', entries: [PUBLISHED] })],
];

const discardedPreferenceValues: [string, string][] = [
  ['malformed JSON', '{'],
  ['a null value', 'null'],
  ['a JSON array', '[]'],
  ['a missing version', JSON.stringify({ value: PREFERENCES })],
  ['an unsupported version', JSON.stringify({ version: 2, value: PREFERENCES })],
  ['a string version', JSON.stringify({ version: '1', value: PREFERENCES })],
];

const discardedHistoryValues: [string, string][] = [
  ['malformed JSON', '{'],
  ['a null value', 'null'],
  ['a JSON array', '[]'],
  ['a missing version', JSON.stringify({ entries: [PUBLISHED.id] })],
  ['an unsupported version', JSON.stringify({ version: 2, entries: [PUBLISHED.id] })],
  ['a string version', JSON.stringify({ version: '1', entries: [PUBLISHED.id] })],
];

describe('local data contract', () => {
  it('uses the freeflow prefix and all-empty safe preference defaults', () => {
    expect(LOCAL_DATA_PREFIX).toBe('freeflow:');
    expect(SAFE_PREFERENCES).toEqual({
      body: [],
      discipline: [],
      level: [],
      equipment: [],
      duration: [],
      channel: [],
    });

    const store = createLocalStore(memoryStorage());

    expect(store.readPreferences()).toEqual(SAFE_PREFERENCES);
  });

  it('returns safe empty values for missing keys', () => {
    const store = createLocalStore(memoryStorage());

    expect(store.readFavourites()).toEqual([]);
    expect(store.readPreferences()).toEqual(SAFE_PREFERENCES);
    expect(store.readRecommendationHistory()).toEqual([]);
  });
});

describe('favourites validation', () => {
  for (const [label, stored] of discardedFavouriteValues) {
    it(`discards stored favourites containing ${label}`, () => {
      const store = createLocalStore(memoryStorage({ [FAVOURITES_KEY]: stored }));

      expect(store.readFavourites()).toEqual([]);
    });
  }

  it('discards invalid favourite entries individually and keeps valid entries', () => {
    const stored = JSON.stringify({
      version: 1,
      entries: [
        PUBLISHED,
        { id: '   ', title: 'Blank Id', channel: 'Channel' },
        { id: 7, title: 'Numeric Id', channel: 'Channel' },
        { title: 'Missing Id', channel: 'Channel' },
        { id: 'missing-title', title: '   ', channel: 'Channel' },
        { id: 'missing-title-field', channel: 'Channel' },
        { id: 'missing-channel', title: 'Title', channel: '' },
        { id: 'missing-channel-field', title: 'Title' },
        null,
        'not an object',
        SECOND,
      ],
    });
    const store = createLocalStore(memoryStorage({ [FAVOURITES_KEY]: stored }));

    expect(store.readFavourites()).toEqual([PUBLISHED, SECOND]);
  });

  it('keeps exactly one entry for a repeated routine id', () => {
    const stored = JSON.stringify({
      version: 1,
      entries: [
        PUBLISHED,
        { ...PUBLISHED, title: 'Updated Synthetic Title', channel: 'Updated Synthetic Channel' },
      ],
    });
    const store = createLocalStore(memoryStorage({ [FAVOURITES_KEY]: stored }));

    const favourites = store.readFavourites();

    expect(favourites).toHaveLength(1);
    expect(favourites[0]?.id).toBe(PUBLISHED.id);
  });

  it('treats a non-array entries value as no favourites', () => {
    const stored = JSON.stringify({ version: 1, entries: PUBLISHED });
    const store = createLocalStore(memoryStorage({ [FAVOURITES_KEY]: stored }));

    expect(store.readFavourites()).toEqual([]);
  });
});

describe('favourites persistence', () => {
  it('persists a new favourite in the versioned envelope', () => {
    const storage = memoryStorage();
    const store = createLocalStore(storage);

    store.addFavourite(PUBLISHED);

    const envelope = parsedFavourites(storage);
    expect(Object.keys(envelope).sort()).toEqual(['entries', 'version']);
    expect(envelope).toEqual({ version: 1, entries: [PUBLISHED] });
    expect(Object.keys((envelope.entries as FavouriteSnapshot[])[0] ?? {}).sort()).toEqual([
      'channel',
      'id',
      'title',
    ]);
    expect(createLocalStore(storage).readFavourites()).toEqual([PUBLISHED]);
  });

  it('updates an existing favourite snapshot without adding a second entry', () => {
    const storage = memoryStorage();
    const store = createLocalStore(storage);

    store.addFavourite(PUBLISHED);
    store.addFavourite({
      ...PUBLISHED,
      title: 'Updated Synthetic Title',
      channel: 'Updated Channel',
    });

    expect(store.readFavourites()).toEqual([
      { ...PUBLISHED, title: 'Updated Synthetic Title', channel: 'Updated Channel' },
    ]);
    expect(parsedFavourites(storage).entries).toHaveLength(1);
  });

  it('adds the same favourite once across store instances sharing storage', () => {
    const storage = memoryStorage();
    const first = createLocalStore(storage);
    const second = createLocalStore(storage);

    first.addFavourite(PUBLISHED);
    second.addFavourite(PUBLISHED);

    expect(first.readFavourites()).toEqual([PUBLISHED]);
    expect(second.readFavourites()).toEqual([PUBLISHED]);
    expect(parsedFavourites(storage).entries).toHaveLength(1);
  });

  it('removes only the requested favourite and persists the remaining entry', () => {
    const storage = memoryStorage();
    const store = createLocalStore(storage);

    store.addFavourite(PUBLISHED);
    store.addFavourite(SECOND);

    store.removeFavourite(PUBLISHED.id);

    expect(store.readFavourites()).toEqual([SECOND]);
    expect(parsedFavourites(storage).entries).toEqual([SECOND]);
    expect(createLocalStore(storage).readFavourites()).toEqual([SECOND]);
  });

  it('leaves favourites unchanged when removing an unknown id', () => {
    const storage = memoryStorage();
    const store = createLocalStore(storage);
    store.addFavourite(PUBLISHED);

    store.removeFavourite('unknown-routine-id');

    expect(store.readFavourites()).toEqual([PUBLISHED]);
  });
});

describe('preferences validation', () => {
  for (const [label, stored] of discardedPreferenceValues) {
    it(`replaces stored preferences containing ${label} with safe defaults`, () => {
      const store = createLocalStore(memoryStorage({ [PREFERENCES_KEY]: stored }));

      expect(store.readPreferences()).toEqual(SAFE_PREFERENCES);
    });
  }

  it('replaces each invalid preference field with its safe default and keeps valid fields', () => {
    const stored = JSON.stringify({
      version: 1,
      value: {
        body: ['full-body'],
        discipline: null,
        level: 'beginner',
        equipment: 7,
        duration: ['under-10'],
      },
    });
    const store = createLocalStore(memoryStorage({ [PREFERENCES_KEY]: stored }));

    expect(store.readPreferences()).toEqual({
      body: ['full-body'],
      discipline: [],
      level: [],
      equipment: [],
      duration: ['under-10'],
      channel: [],
    });
  });

  it('replaces invalid body and duration fields while keeping the other valid fields', () => {
    const stored = JSON.stringify({
      version: 1,
      value: {
        body: null,
        discipline: ['yoga'],
        level: ['advanced'],
        equipment: ['mat'],
        duration: 42,
      },
    });
    const store = createLocalStore(memoryStorage({ [PREFERENCES_KEY]: stored }));

    expect(store.readPreferences()).toEqual({
      body: [],
      discipline: ['yoga'],
      level: ['advanced'],
      equipment: ['mat'],
      duration: [],
      channel: [],
    });
  });

  it('treats a non-object value as safe preferences', () => {
    const stored = JSON.stringify({ version: 1, value: ['full-body'] });
    const store = createLocalStore(memoryStorage({ [PREFERENCES_KEY]: stored }));

    expect(store.readPreferences()).toEqual(SAFE_PREFERENCES);
  });

  it('retains valid channel values and ignores unknown preference fields', () => {
    const stored = JSON.stringify({
      version: 1,
      value: { ...SAFE_PREFERENCES, body: ['full-body'], channel: ['studio'], extra: 'ignored' },
    });
    const store = createLocalStore(memoryStorage({ [PREFERENCES_KEY]: stored }));

    expect(store.readPreferences()).toEqual({
      ...SAFE_PREFERENCES,
      body: ['full-body'],
      channel: ['studio'],
    });
  });

  it('replaces an invalid channel field with its safe default and keeps valid fields', () => {
    const stored = JSON.stringify({
      version: 1,
      value: { ...SAFE_PREFERENCES, body: ['full-body'], channel: ['studio', 7] },
    });
    const store = createLocalStore(memoryStorage({ [PREFERENCES_KEY]: stored }));

    expect(store.readPreferences()).toEqual({ ...SAFE_PREFERENCES, body: ['full-body'] });
  });

  it('persists every preference facet including channel in the versioned envelope', () => {
    const storage = memoryStorage();
    const store = createLocalStore(storage);
    const withChannel: VisitorPreferences = {
      ...PREFERENCES,
      channel: ['11111111-1111-4111-8111-111111111111'],
    };

    store.savePreferences(withChannel);

    expect(parsedPreferences(storage)).toEqual({ version: 1, value: withChannel });
    expect(store.readPreferences()).toEqual(withChannel);
    expect(createLocalStore(storage).readPreferences()).toEqual(withChannel);
  });

  it('persists preferences in the versioned envelope and round-trips them', () => {
    const storage = memoryStorage();
    const store = createLocalStore(storage);

    store.savePreferences(PREFERENCES);

    const envelope = parsedPreferences(storage);
    expect(Object.keys(envelope).sort()).toEqual(['value', 'version']);
    expect(envelope).toEqual({ version: 1, value: PREFERENCES });
    expect(store.readPreferences()).toEqual(PREFERENCES);
    expect(createLocalStore(storage).readPreferences()).toEqual(PREFERENCES);
  });
});

describe('daily selection validation', () => {
  const SELECTION = {
    date: '2026-05-17',
    preferencesKey: 'body=hamstrings|channel=second',
    routineId: PUBLISHED_ROUTINE_ID,
  };

  it('returns null when no daily selection is stored', () => {
    const store = createLocalStore(memoryStorage());

    expect(store.readDailySelection()).toBeNull();
  });

  it('round-trips the daily selection through the versioned envelope', () => {
    const storage = memoryStorage();
    const store = createLocalStore(storage);

    store.saveDailySelection(SELECTION);

    expect(parsedDailySelection(storage)).toEqual({ version: 1, value: SELECTION });
    expect(store.readDailySelection()).toEqual(SELECTION);
    expect(createLocalStore(storage).readDailySelection()).toEqual(SELECTION);
  });

  const discardedDailySelectionValues: [string, string][] = [
    ['malformed JSON', '{'],
    ['a null value', 'null'],
    ['a JSON array', '[]'],
    ['a missing version', JSON.stringify({ value: SELECTION })],
    ['an unsupported version', JSON.stringify({ version: 2, value: SELECTION })],
    ['a string version', JSON.stringify({ version: '1', value: SELECTION })],
    ['a missing value', JSON.stringify({ version: 1 })],
    ['a non-object value', JSON.stringify({ version: 1, value: 'selection' })],
    [
      'an invalid date format',
      JSON.stringify({ version: 1, value: { ...SELECTION, date: '17-05-2026' } }),
    ],
    [
      'an impossible calendar date',
      JSON.stringify({ version: 1, value: { ...SELECTION, date: '2026-02-30' } }),
    ],
    [
      'a blank preferences key',
      JSON.stringify({ version: 1, value: { ...SELECTION, preferencesKey: '   ' } }),
    ],
    [
      'a numeric preferences key',
      JSON.stringify({ version: 1, value: { ...SELECTION, preferencesKey: 7 } }),
    ],
    [
      'a blank routine id',
      JSON.stringify({ version: 1, value: { ...SELECTION, routineId: '   ' } }),
    ],
    ['a numeric routine id', JSON.stringify({ version: 1, value: { ...SELECTION, routineId: 7 } })],
    [
      'a non-UUID routine id',
      JSON.stringify({ version: 1, value: { ...SELECTION, routineId: 'not-a-uuid' } }),
    ],
  ];

  for (const [label, stored] of discardedDailySelectionValues) {
    it(`returns null for a stored daily selection containing ${label}`, () => {
      const store = createLocalStore(memoryStorage({ [DAILY_SELECTION_KEY]: stored }));

      expect(store.readDailySelection()).toBeNull();
    });
  }

  it('returns null for a stored daily selection with a non-UUID routine id', () => {
    const stored = JSON.stringify({
      version: 1,
      value: { ...SELECTION, routineId: 'routine-without-uuid-format' },
    });
    const store = createLocalStore(memoryStorage({ [DAILY_SELECTION_KEY]: stored }));

    expect(store.readDailySelection()).toBeNull();
  });

  it('keeps the previous daily selection when saving a non-UUID routine id', () => {
    const storage = memoryStorage({
      [DAILY_SELECTION_KEY]: JSON.stringify({ version: 1, value: SELECTION }),
    });
    const store = createLocalStore(storage);

    store.saveDailySelection({ ...SELECTION, routineId: 'routine-without-uuid-format' });

    expect(store.readDailySelection()).toEqual(SELECTION);
    expect(parsedDailySelection(storage)).toEqual({ version: 1, value: SELECTION });
  });

  it('replaces a malformed daily selection after saving a new one', () => {
    const storage = memoryStorage({ [DAILY_SELECTION_KEY]: '{' });
    const store = createLocalStore(storage);

    store.saveDailySelection(SELECTION);

    expect(store.readDailySelection()).toEqual(SELECTION);
  });

  it('clears only the daily selection', () => {
    const storage = memoryStorage({
      [DAILY_SELECTION_KEY]: JSON.stringify({ version: 1, value: SELECTION }),
      [FAVOURITES_KEY]: JSON.stringify({ version: 1, entries: [PUBLISHED] }),
    });
    const store = createLocalStore(storage);

    store.clearDailySelection();

    expect(storage.getItem(DAILY_SELECTION_KEY)).toBeNull();
    expect(store.readFavourites()).toEqual([PUBLISHED]);
  });

  it('keeps the daily selection in memory when storage is unavailable', () => {
    const store = createLocalStore(null);

    expect(store.readDailySelection()).toBeNull();
    store.saveDailySelection(SELECTION);
    expect(store.readDailySelection()).toEqual(SELECTION);
    store.clearDailySelection();
    expect(store.readDailySelection()).toBeNull();
  });
});

describe('recommendation history validation', () => {
  for (const [label, stored] of discardedHistoryValues) {
    it(`discards stored recommendation history containing ${label}`, () => {
      const store = createLocalStore(memoryStorage({ [HISTORY_KEY]: stored }));

      expect(store.readRecommendationHistory()).toEqual([]);
    });
  }

  it('discards invalid entries individually and keeps valid entries', () => {
    const stored = JSON.stringify({
      version: 1,
      entries: ['first-routine', 7, '', '   ', null, 'second-routine'],
    });
    const store = createLocalStore(memoryStorage({ [HISTORY_KEY]: stored }));

    expect(store.readRecommendationHistory()).toEqual(['first-routine', 'second-routine']);
  });

  it('collapses duplicate routine ids', () => {
    const stored = JSON.stringify({
      version: 1,
      entries: ['first-routine', 'second-routine', 'first-routine'],
    });
    const store = createLocalStore(memoryStorage({ [HISTORY_KEY]: stored }));

    expect(store.readRecommendationHistory()).toEqual(['first-routine', 'second-routine']);
  });

  it('treats a non-array entries value as no history', () => {
    const stored = JSON.stringify({ version: 1, entries: 'first-routine' });
    const store = createLocalStore(memoryStorage({ [HISTORY_KEY]: stored }));

    expect(store.readRecommendationHistory()).toEqual([]);
  });

  it('persists history in the versioned envelope and round-trips it', () => {
    const storage = memoryStorage();
    const store = createLocalStore(storage);
    const ids = ['first-routine', 'second-routine'];

    store.saveRecommendationHistory(ids);

    const envelope = parsedHistory(storage);
    expect(Object.keys(envelope).sort()).toEqual(['entries', 'version']);
    expect(envelope).toEqual({ version: 1, entries: ids });
    expect(store.readRecommendationHistory()).toEqual(ids);
    expect(createLocalStore(storage).readRecommendationHistory()).toEqual(ids);
  });
});

describe('recommendation history recording', () => {
  it('stores the newest recommendation first', () => {
    const storage = memoryStorage();
    const store = createLocalStore(storage);

    store.recordRecommendation('routine-first');
    store.recordRecommendation('routine-second');

    expect(store.readRecommendationHistory()).toEqual(['routine-second', 'routine-first']);
    expect(parsedHistory(storage)).toEqual({
      version: 1,
      entries: ['routine-second', 'routine-first'],
    });
    expect(createLocalStore(storage).readRecommendationHistory()).toEqual([
      'routine-second',
      'routine-first',
    ]);
  });

  it('moves a repeated recommendation to the front without duplicating it', () => {
    const store = createLocalStore(memoryStorage());

    store.recordRecommendation('routine-first');
    store.recordRecommendation('routine-second');
    store.recordRecommendation('routine-first');

    expect(store.readRecommendationHistory()).toEqual(['routine-first', 'routine-second']);
  });

  it('caps the stored history at 30 entries and drops the oldest', () => {
    const store = createLocalStore(memoryStorage());

    for (let index = 0; index < 31; index += 1) {
      store.recordRecommendation(`routine-${index}`);
    }

    const history = store.readRecommendationHistory();
    expect(history).toHaveLength(30);
    expect(history[0]).toBe('routine-30');
    expect(history[29]).toBe('routine-1');
    expect(history).not.toContain('routine-0');
  });
});

describe('clearing product data', () => {
  it('removes every freeflow key and keeps unrelated storage', () => {
    const storage = memoryStorage({
      [FAVOURITES_KEY]: JSON.stringify({ version: 1, entries: [PUBLISHED] }),
      [PREFERENCES_KEY]: JSON.stringify({ version: 1, value: PREFERENCES }),
      [DAILY_SELECTION_KEY]: JSON.stringify({
        version: 1,
        value: {
          date: '2026-05-17',
          preferencesKey: 'body=full-body',
          routineId: PUBLISHED_ROUTINE_ID,
        },
      }),
      [HISTORY_KEY]: JSON.stringify({ version: 1, entries: [PUBLISHED.id] }),
      'freeflow:future-state': JSON.stringify({ version: 1, entries: [] }),
      'unrelated-app-key': 'keep-me',
      'otherfreeflow:state': 'keep-me-too',
      freeflow: 'no-colon-key',
    });
    const store = createLocalStore(storage);

    store.clearProductData();

    expect(storage.getItem(FAVOURITES_KEY)).toBeNull();
    expect(storage.getItem(PREFERENCES_KEY)).toBeNull();
    expect(storage.getItem(DAILY_SELECTION_KEY)).toBeNull();
    expect(storage.getItem(HISTORY_KEY)).toBeNull();
    expect(storage.getItem('freeflow:future-state')).toBeNull();
    expect(storage.getItem('unrelated-app-key')).toBe('keep-me');
    expect(storage.getItem('otherfreeflow:state')).toBe('keep-me-too');
    expect(storage.getItem('freeflow')).toBe('no-colon-key');
    expect(store.readFavourites()).toEqual([]);
    expect(store.readPreferences()).toEqual(SAFE_PREFERENCES);
    expect(store.readRecommendationHistory()).toEqual([]);
  });

  it('removes persisted product keys even when writes fail', () => {
    const storage = storageThatThrowsOnWrite({
      [FAVOURITES_KEY]: JSON.stringify({ version: 1, entries: [PUBLISHED] }),
      [PREFERENCES_KEY]: JSON.stringify({ version: 1, value: PREFERENCES }),
      [HISTORY_KEY]: JSON.stringify({ version: 1, entries: [PUBLISHED.id] }),
      'unrelated-app-key': 'keep-me',
    });
    const store = createLocalStore(storage);

    store.clearProductData();

    expect(storage.getItem(FAVOURITES_KEY)).toBeNull();
    expect(storage.getItem(PREFERENCES_KEY)).toBeNull();
    expect(storage.getItem(HISTORY_KEY)).toBeNull();
    expect(storage.getItem('unrelated-app-key')).toBe('keep-me');
  });

  it('clears in-memory values when storage is unavailable', () => {
    const store = createLocalStore(null);
    store.addFavourite(PUBLISHED);
    store.savePreferences(PREFERENCES);
    store.saveRecommendationHistory([PUBLISHED.id]);

    store.clearProductData();

    expect(store.readFavourites()).toEqual([]);
    expect(store.readPreferences()).toEqual(SAFE_PREFERENCES);
    expect(store.readRecommendationHistory()).toEqual([]);
  });
});

describe('storage availability', () => {
  it('reports persistent storage and round-trips every value through it', () => {
    const storage = memoryStorage();
    const store = createLocalStore(storage);

    expect(store.isPersistent()).toBe(true);
    store.addFavourite(PUBLISHED);
    store.savePreferences(PREFERENCES);
    store.saveRecommendationHistory([PUBLISHED.id]);

    const reloaded = createLocalStore(storage);
    expect(reloaded.isPersistent()).toBe(true);
    expect(reloaded.readFavourites()).toEqual([PUBLISHED]);
    expect(reloaded.readPreferences()).toEqual(PREFERENCES);
    expect(reloaded.readRecommendationHistory()).toEqual([PUBLISHED.id]);
  });

  it('falls back to session memory when no storage is supplied', () => {
    const store = createLocalStore(null);

    expect(store.isPersistent()).toBe(false);
    expect(store.readFavourites()).toEqual([]);
    expect(store.readPreferences()).toEqual(SAFE_PREFERENCES);
    expect(store.readRecommendationHistory()).toEqual([]);

    store.addFavourite(PUBLISHED);
    store.savePreferences(PREFERENCES);
    store.saveRecommendationHistory([PUBLISHED.id]);

    expect(store.readFavourites()).toEqual([PUBLISHED]);
    expect(store.readPreferences()).toEqual(PREFERENCES);
    expect(store.readRecommendationHistory()).toEqual([PUBLISHED.id]);

    store.removeFavourite(PUBLISHED.id);
    expect(store.readFavourites()).toEqual([]);
  });

  it('falls back to session memory when reading storage throws', () => {
    const store = createLocalStore(storageThatThrowsOnAccess());

    expect(store.isPersistent()).toBe(false);
    expect(store.readFavourites()).toEqual([]);
    expect(store.readPreferences()).toEqual(SAFE_PREFERENCES);
    expect(store.readRecommendationHistory()).toEqual([]);

    store.addFavourite(PUBLISHED);

    expect(store.readFavourites()).toEqual([PUBLISHED]);
  });

  it('falls back to session memory when writing storage throws', () => {
    const store = createLocalStore(storageThatThrowsOnWrite());

    expect(store.isPersistent()).toBe(false);
    store.addFavourite(PUBLISHED);
    expect(store.readFavourites()).toEqual([PUBLISHED]);

    store.removeFavourite(PUBLISHED.id);
    expect(store.readFavourites()).toEqual([]);

    store.savePreferences(PREFERENCES);
    expect(store.readPreferences()).toEqual(PREFERENCES);
  });

  it('shares one client store instance and its in-memory values', () => {
    const store = getLocalStore();
    store.clearProductData();
    store.addFavourite(PUBLISHED);

    expect(getLocalStore()).toBe(store);
    expect(store.readFavourites()).toEqual([PUBLISHED]);
  });
});
