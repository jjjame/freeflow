import type { CatalogRoutineDetail } from './catalog';
import type { DailySelectionState, VisitorPreferences } from './local-data';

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
}

export interface KnownFacetValues {
  body: string[];
  discipline: string[];
  level: string[];
  equipment: string[];
  duration: string[];
  channel: string[];
}

function notImplemented(operation: string): never {
  throw new Error(`${operation} not implemented`);
}

export function canonicalPreferences(
  preferences: Partial<VisitorPreferences>,
): VisitorPreferences {
  void preferences;
  return notImplemented('canonicalPreferences');
}

export function sanitizePreferences(
  preferences: VisitorPreferences,
  known: KnownFacetValues,
): VisitorPreferences {
  void preferences;
  void known;
  return notImplemented('sanitizePreferences');
}

export function preferencesKey(preferences: VisitorPreferences): string {
  void preferences;
  return notImplemented('preferencesKey');
}

export function localDateKey(date?: Date): string {
  void date;
  return notImplemented('localDateKey');
}

export function isDailySelectionCurrent(
  selection: DailySelectionState | null,
  date: string,
  key: string,
): boolean {
  void selection;
  void date;
  void key;
  return notImplemented('isDailySelectionCurrent');
}

export function parseDailyRequest(
  params: URLSearchParams,
): { ok: true; request: DailyRequest } | { ok: false; error: 'invalid_date' | 'invalid_request' } {
  void params;
  return notImplemented('parseDailyRequest');
}
