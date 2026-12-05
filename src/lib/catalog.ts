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
  getPublishedRoutine(id: string): Promise<CatalogRoutine | null>;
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
  cursor?: string | null;
}

export function buildCatalogSearchHref(state: CatalogSearchHrefState): string {
  const params = new URLSearchParams();
  if (state.query) {
    params.set('q', state.query);
  }
  for (const slug of state.body) {
    params.append('body', slug);
  }
  if (state.cursor) {
    params.set('cursor', state.cursor);
  }
  const queryString = params.toString();
  return queryString ? `/?${queryString}` : '/';
}
