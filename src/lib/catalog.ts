import { normalizeDurationRangeIds } from './duration-ranges';
import type { TagKind } from './taxonomy';

export type RoutineStatus = 'draft' | 'published' | 'unpublished';
export type SourceStatus = 'available' | 'unavailable';

export interface RoutineVisibility {
  status: RoutineStatus;
  sourceStatus: SourceStatus;
}

export interface CatalogRoutine {
  id: string;
  title: string;
  channel: string;
  durationSeconds: number;
  sourceStatus: SourceStatus;
}

export interface RoutineTag {
  id: string;
  kind: TagKind;
  name: string;
  slug: string;
}

export interface CatalogRoutineDetail extends CatalogRoutine {
  youtubeVideoId: string;
  tags: RoutineTag[];
}

export const SEARCH_QUERY_MAX_LENGTH = 200;
export const SEARCH_PAGE_SIZE = 24;

export interface SearchQuery {
  text: string;
  tooLong: boolean;
}

export interface CatalogSearchResult {
  routines: CatalogRoutine[];
  totalCount: number;
  pageNumber: number;
  pageCount: number;
  nextCursor: string | null;
}

export interface CatalogSearchFilters {
  body?: string[];
  discipline?: string[];
  level?: string[];
  equipment?: string[];
  channel?: string[];
  duration?: string[];
}

export interface CatalogChannelOption {
  id: string;
  displayName: string;
}

export interface CatalogService {
  listPublishedRoutines(): Promise<CatalogRoutine[]>;
  searchPublishedRoutines(
    query: string,
    cursor?: string | null,
    filters?: CatalogSearchFilters,
  ): Promise<CatalogSearchResult>;
  listChannelOptions(): Promise<CatalogChannelOption[]>;
  getPublishedRoutine(id: string): Promise<CatalogRoutineDetail | null>;
}

export function parseSearchQuery(raw: string | null | undefined): SearchQuery {
  const text = (raw ?? '').trim();
  return { text, tooLong: text.length > SEARCH_QUERY_MAX_LENGTH };
}

export function isPubliclyVisible(routine: RoutineVisibility): boolean {
  return routine.status === 'published' && routine.sourceStatus === 'available';
}

export function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;
  const paddedMinutes = String(minutes).padStart(2, '0');
  const paddedSeconds = String(remainingSeconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${paddedMinutes}:${paddedSeconds}` : `${minutes}:${paddedSeconds}`;
}

export interface CatalogSearchHrefState {
  query: string;
  body: string[];
  discipline?: string[];
  level?: string[];
  equipment?: string[];
  channel?: string[];
  duration?: string[];
  cursor?: string | null;
}

export function normalizeFacetValues(values: readonly string[] = []): string[] {
  const normalized: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (trimmed && !normalized.includes(trimmed)) {
      normalized.push(trimmed);
    }
  }
  return normalized;
}

export function buildCatalogSearchHref(state: CatalogSearchHrefState): string {
  const params = new URLSearchParams();
  if (state.query) {
    params.set('q', state.query);
  }
  for (const slug of normalizeFacetValues(state.body)) {
    params.append('body', slug);
  }
  for (const value of normalizeFacetValues(state.discipline)) {
    params.append('discipline', value);
  }
  for (const value of normalizeFacetValues(state.level)) {
    params.append('level', value);
  }
  for (const value of normalizeFacetValues(state.equipment)) {
    params.append('equipment', value);
  }
  for (const value of normalizeFacetValues(state.channel)) {
    params.append('channel', value);
  }
  for (const id of normalizeDurationRangeIds(state.duration ?? [])) {
    params.append('duration', id);
  }
  if (state.cursor) {
    params.set('cursor', state.cursor);
  }
  const queryString = params.toString();
  return queryString ? `/?${queryString}` : '/';
}
