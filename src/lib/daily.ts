import { normalizeFacetValues, type CatalogRoutineDetail } from './catalog';
import { normalizeDurationRangeIds } from './duration-ranges';
import { isLocalDateKey, type DailySelectionState, type VisitorPreferences } from './local-data';

export type DailyStatus = 'selected' | 'no_match' | 'pool_empty';

export interface DailyRequest {
  date: string;
  preferences: VisitorPreferences;
  currentRoutineId: string | null;
}

export interface DailyResult {
  status: DailyStatus;
  date: string;
  preferences: VisitorPreferences;
  preferencesKey: string;
  routine: CatalogRoutineDetail | null;
  candidates: CatalogRoutineDetail[];
}

export interface DailySelectionInput {
  candidates: CatalogRoutineDetail[];
  selection: DailySelectionState | null;
  history: readonly string[];
  date: string;
  preferencesKey: string;
  alternative: boolean;
}

export type DailySelectionOutcome =
  | { status: 'selected'; routine: CatalogRoutineDetail }
  | { status: 'no_different_match'; routine: CatalogRoutineDetail }
  | { status: 'no_match'; routine: null };

export function selectDailyCandidate(input: DailySelectionInput): DailySelectionOutcome {
  const { candidates, history, date, preferencesKey: key, alternative } = input;
  if (candidates.length === 0) {
    return { status: 'no_match', routine: null };
  }
  const recent = new Set(history.slice(0, 30));
  const storedCandidate =
    input.selection !== null &&
    input.selection.date === date &&
    input.selection.preferencesKey === key
      ? (candidates.find((candidate) => candidate.id === input.selection?.routineId) ?? null)
      : null;

  if (alternative) {
    const storedId = input.selection?.routineId;
    const current =
      (storedId ? candidates.find((candidate) => candidate.id === storedId) : undefined) ??
      candidates[0];
    const others = candidates.filter((candidate) => candidate.id !== current.id);
    const chosen = others.find((candidate) => !recent.has(candidate.id)) ?? others[0];
    return chosen
      ? { status: 'selected', routine: chosen }
      : { status: 'no_different_match', routine: current };
  }

  if (storedCandidate) {
    return { status: 'selected', routine: storedCandidate };
  }
  const chosen = candidates.find((candidate) => !recent.has(candidate.id)) ?? candidates[0];
  return { status: 'selected', routine: chosen };
}

export function pruneRecommendationHistory(
  history: readonly string[],
  eligibleCandidateIds: readonly string[],
): string[] {
  const eligible = new Set(eligibleCandidateIds);
  const seen = new Set<string>();
  const pruned: string[] = [];
  for (const id of history) {
    if (eligible.has(id) && !seen.has(id)) {
      seen.add(id);
      pruned.push(id);
    }
  }
  return pruned;
}

export interface KnownFacetValues {
  body: string[];
  discipline: string[];
  level: string[];
  equipment: string[];
  duration: string[];
  channel: string[];
}

const PREFERENCE_FIELDS = [
  'body',
  'discipline',
  'level',
  'equipment',
  'duration',
  'channel',
] as const;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function canonicalValues(values: readonly string[] | undefined): string[] {
  const result: string[] = [];
  for (const value of values ?? []) {
    const trimmed = value.trim();
    if (trimmed.length > 0) {
      result.push(trimmed);
    }
  }
  return [...new Set(result)].sort();
}

export function canonicalPreferences(preferences: Partial<VisitorPreferences>): VisitorPreferences {
  const canonical = {} as VisitorPreferences;
  for (const field of PREFERENCE_FIELDS) {
    canonical[field] = canonicalValues(preferences[field]);
  }
  return canonical;
}

export function sanitizePreferences(
  preferences: VisitorPreferences,
  known: KnownFacetValues,
): VisitorPreferences {
  const canonical = canonicalPreferences(preferences);
  const sanitized = {} as VisitorPreferences;
  for (const field of PREFERENCE_FIELDS) {
    const allowed = new Set(known[field]);
    sanitized[field] = canonical[field].filter((value) => allowed.has(value));
  }
  return sanitized;
}

export function preferencesKey(preferences: VisitorPreferences): string {
  return JSON.stringify(canonicalPreferences(preferences));
}

export function localDateKey(date: Date = new Date()): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isDailySelectionCurrent(
  selection: DailySelectionState | null,
  date: string,
  key: string,
): boolean {
  return selection !== null && selection.date === date && selection.preferencesKey === key;
}

export type DailyRequestParse =
  | { ok: true; request: DailyRequest }
  | { ok: false; error: 'invalid_date' | 'invalid_request' };

export function parseDailyRequest(params: URLSearchParams): DailyRequestParse {
  const date = params.get('date');
  if (!isLocalDateKey(date)) {
    return { ok: false, error: 'invalid_date' };
  }
  const current = params.get('current');
  if (current !== null && !uuidPattern.test(current)) {
    return { ok: false, error: 'invalid_request' };
  }
  const preferences: VisitorPreferences = {
    body: normalizeFacetValues(params.getAll('body')),
    discipline: normalizeFacetValues(params.getAll('discipline')),
    level: normalizeFacetValues(params.getAll('level')),
    equipment: normalizeFacetValues(params.getAll('equipment')),
    duration: normalizeDurationRangeIds(params.getAll('duration')),
    channel: normalizeFacetValues(params.getAll('channel')),
  };
  return { ok: true, request: { date, preferences, currentRoutineId: current } };
}
