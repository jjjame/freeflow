export const LOCAL_DATA_PREFIX = 'freeflow:';

const FAVOURITES_KEY = `${LOCAL_DATA_PREFIX}favourites`;
const PREFERENCES_KEY = `${LOCAL_DATA_PREFIX}preferences`;
export const DAILY_SELECTION_KEY = `${LOCAL_DATA_PREFIX}daily-selection`;
const HISTORY_KEY = `${LOCAL_DATA_PREFIX}recommendation-history`;
const STORAGE_PROBE_KEY = `${LOCAL_DATA_PREFIX}storage-probe`;
const PREFERENCE_FIELDS = [
  'body',
  'discipline',
  'level',
  'equipment',
  'duration',
  'channel',
] as const;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface FavouriteSnapshot {
  id: string;
  title: string;
  channel: string;
}

export interface VisitorPreferences {
  body: string[];
  discipline: string[];
  level: string[];
  equipment: string[];
  duration: string[];
  channel: string[];
}

export interface DailySelectionState {
  date: string;
  preferencesKey: string;
  routineId: string;
}

export const SAFE_PREFERENCES: VisitorPreferences = {
  body: [],
  discipline: [],
  level: [],
  equipment: [],
  duration: [],
  channel: [],
};

export interface LocalStore {
  isPersistent(): boolean;
  subscribeToPersistence(listener: (persistent: boolean) => void): () => void;
  readFavourites(): FavouriteSnapshot[];
  addFavourite(snapshot: FavouriteSnapshot): void;
  removeFavourite(id: string): void;
  readPreferences(): VisitorPreferences;
  savePreferences(preferences: VisitorPreferences): void;
  readDailySelection(): DailySelectionState | null;
  saveDailySelection(state: DailySelectionState): void;
  clearDailySelection(): void;
  readRecommendationHistory(): string[];
  saveRecommendationHistory(ids: string[]): void;
  recordRecommendation(id: string): void;
  clearProductData(): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isRealCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) {
    return false;
  }
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthLengths = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= monthLengths[month - 1];
}

export function isLocalDateKey(value: unknown): value is string {
  return typeof value === 'string' && isRealCalendarDate(value);
}

function readEnvelope(raw: string | null): Record<string, unknown> | null {
  if (raw === null) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) && parsed.version === 1 ? parsed : null;
  } catch {
    return null;
  }
}

function parseFavourites(raw: string | null): FavouriteSnapshot[] {
  const envelope = readEnvelope(raw);
  if (!envelope || !Array.isArray(envelope.entries)) {
    return [];
  }
  const seen = new Set<string>();
  const favourites: FavouriteSnapshot[] = [];
  for (const entry of envelope.entries) {
    if (
      !isRecord(entry) ||
      !isNonBlankString(entry.id) ||
      !isNonBlankString(entry.title) ||
      !isNonBlankString(entry.channel) ||
      seen.has(entry.id)
    ) {
      continue;
    }
    seen.add(entry.id);
    favourites.push({ id: entry.id, title: entry.title, channel: entry.channel });
  }
  return favourites;
}

function safePreferences(): VisitorPreferences {
  return { body: [], discipline: [], level: [], equipment: [], duration: [], channel: [] };
}

function parsePreferences(raw: string | null): VisitorPreferences {
  const envelope = readEnvelope(raw);
  if (!envelope || !isRecord(envelope.value)) {
    return safePreferences();
  }
  const preferences = safePreferences();
  for (const field of PREFERENCE_FIELDS) {
    const value = envelope.value[field];
    if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
      preferences[field] = [...value];
    }
  }
  return preferences;
}

function parseDailySelection(raw: string | null): DailySelectionState | null {
  const envelope = readEnvelope(raw);
  if (!envelope || !isRecord(envelope.value)) {
    return null;
  }
  const { date, preferencesKey, routineId } = envelope.value;
  if (
    !isLocalDateKey(date) ||
    !isNonBlankString(preferencesKey) ||
    !isNonBlankString(routineId) ||
    !uuidPattern.test(routineId)
  ) {
    return null;
  }
  return { date, preferencesKey, routineId };
}

function parseHistory(raw: string | null): string[] {
  const envelope = readEnvelope(raw);
  if (!envelope || !Array.isArray(envelope.entries)) {
    return [];
  }
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const entry of envelope.entries) {
    if (!isNonBlankString(entry) || seen.has(entry)) {
      continue;
    }
    seen.add(entry);
    ids.push(entry);
  }
  return ids;
}

export function createLocalStore(storage?: Storage | null): LocalStore {
  const target = storage ?? null;
  const memory = new Map<string, string>();
  const persistenceListeners = new Set<(persistent: boolean) => void>();
  let persistent = false;

  if (target) {
    try {
      target.setItem(STORAGE_PROBE_KEY, '1');
      persistent = target.getItem(STORAGE_PROBE_KEY) === '1';
      target.removeItem(STORAGE_PROBE_KEY);
    } catch {
      persistent = false;
    }
  }

  function disablePersistence(): void {
    if (!persistent) {
      return;
    }
    persistent = false;
    for (const listener of persistenceListeners) {
      listener(false);
    }
  }

  function read(key: string): string | null {
    if (persistent && target) {
      try {
        return target.getItem(key);
      } catch {
        disablePersistence();
      }
    }
    return memory.get(key) ?? null;
  }

  function write(key: string, value: string): void {
    if (persistent && target) {
      try {
        target.setItem(key, value);
        return;
      } catch {
        disablePersistence();
      }
    }
    memory.set(key, value);
  }

  function writeEnvelope(key: string, value: unknown): void {
    write(key, JSON.stringify(value));
  }

  function remove(key: string): void {
    if (target) {
      try {
        target.removeItem(key);
      } catch {
        disablePersistence();
      }
    }
    memory.delete(key);
  }

  return {
    isPersistent: () => persistent,
    subscribeToPersistence(listener) {
      persistenceListeners.add(listener);
      return () => {
        persistenceListeners.delete(listener);
      };
    },
    readFavourites: () => parseFavourites(read(FAVOURITES_KEY)),
    addFavourite(snapshot) {
      const favourites = parseFavourites(read(FAVOURITES_KEY));
      const index = favourites.findIndex((entry) => entry.id === snapshot.id);
      const normalized: FavouriteSnapshot = {
        id: snapshot.id,
        title: snapshot.title,
        channel: snapshot.channel,
      };
      if (index === -1) {
        favourites.push(normalized);
      } else {
        favourites[index] = normalized;
      }
      writeEnvelope(FAVOURITES_KEY, { version: 1, entries: favourites });
    },
    removeFavourite(id) {
      const favourites = parseFavourites(read(FAVOURITES_KEY)).filter((entry) => entry.id !== id);
      writeEnvelope(FAVOURITES_KEY, { version: 1, entries: favourites });
    },
    readPreferences: () => parsePreferences(read(PREFERENCES_KEY)),
    savePreferences(preferences) {
      const normalized = safePreferences();
      for (const field of PREFERENCE_FIELDS) {
        normalized[field] = [...preferences[field]];
      }
      writeEnvelope(PREFERENCES_KEY, { version: 1, value: normalized });
    },
    readDailySelection: () => parseDailySelection(read(DAILY_SELECTION_KEY)),
    saveDailySelection(state) {
      if (
        !isLocalDateKey(state.date) ||
        !isNonBlankString(state.preferencesKey) ||
        !isNonBlankString(state.routineId) ||
        !uuidPattern.test(state.routineId)
      ) {
        return;
      }
      writeEnvelope(DAILY_SELECTION_KEY, {
        version: 1,
        value: {
          date: state.date,
          preferencesKey: state.preferencesKey,
          routineId: state.routineId,
        },
      });
    },
    clearDailySelection() {
      remove(DAILY_SELECTION_KEY);
    },
    readRecommendationHistory: () => parseHistory(read(HISTORY_KEY)),
    saveRecommendationHistory(ids) {
      writeEnvelope(HISTORY_KEY, { version: 1, entries: ids });
    },
    recordRecommendation(id) {
      const value = id.trim();
      if (value === '') {
        return;
      }
      const entries = parseHistory(read(HISTORY_KEY)).filter((entry) => entry !== value);
      entries.unshift(value);
      writeEnvelope(HISTORY_KEY, { version: 1, entries: entries.slice(0, 30) });
    },
    clearProductData() {
      if (target) {
        try {
          const keys: string[] = [];
          for (let index = 0; index < target.length; index += 1) {
            const key = target.key(index);
            if (key !== null && key.startsWith(LOCAL_DATA_PREFIX)) {
              keys.push(key);
            }
          }
          for (const key of keys) {
            target.removeItem(key);
          }
        } catch {
          disablePersistence();
        }
      }
      for (const key of [...memory.keys()]) {
        if (key.startsWith(LOCAL_DATA_PREFIX)) {
          memory.delete(key);
        }
      }
    },
  };
}

let localStore: LocalStore | undefined;

export function getLocalStore(): LocalStore {
  if (!localStore) {
    let storage: Storage | null = null;
    if (typeof window !== 'undefined') {
      try {
        storage = window.localStorage;
      } catch {
        storage = null;
      }
    }
    localStore = createLocalStore(storage);
  }
  return localStore;
}
