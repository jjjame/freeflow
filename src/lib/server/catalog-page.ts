import { error } from '@sveltejs/kit';
import {
  normalizeFacetValues,
  parseSearchQuery,
  type CatalogRoutine,
  type CatalogRoutineDetail,
  type CatalogSearchResult,
  type CatalogService,
} from '../catalog';
import { normalizeDurationRangeIds } from '../duration-ranges';

export interface CatalogPageData {
  routines: CatalogRoutine[];
}

export interface RoutinePageData {
  routine: CatalogRoutineDetail;
}

export interface CatalogSearchPageOptions {
  query?: string | null;
  cursor?: string | null;
  body?: string[];
  discipline?: string[];
  level?: string[];
  equipment?: string[];
  channel?: string[];
  duration?: string[];
}

export interface CatalogSearchPageData extends CatalogSearchResult {
  query: string;
  queryError: 'too_long' | null;
  body: string[];
  discipline: string[];
  level: string[];
  equipment: string[];
  channel: string[];
  duration: string[];
}

export async function loadCatalogSearchPage(
  service: CatalogService,
  options: CatalogSearchPageOptions = {},
): Promise<CatalogSearchPageData> {
  const parsed = parseSearchQuery(options.query);
  const body = normalizeFacetValues(options.body);
  const discipline = normalizeFacetValues(options.discipline);
  const level = normalizeFacetValues(options.level);
  const equipment = normalizeFacetValues(options.equipment);
  const channel = normalizeFacetValues(options.channel);
  const duration = normalizeDurationRangeIds(options.duration ?? []);
  if (parsed.tooLong) {
    return {
      routines: [],
      totalCount: 0,
      pageNumber: 1,
      pageCount: 1,
      nextCursor: null,
      query: parsed.text,
      queryError: 'too_long',
      body,
      discipline,
      level,
      equipment,
      channel,
      duration,
    };
  }
  try {
    const result = await service.searchPublishedRoutines(parsed.text, options.cursor, {
      body,
      discipline,
      level,
      equipment,
      channel,
      duration,
    });
    return {
      ...result,
      query: parsed.text,
      queryError: null,
      body,
      discipline,
      level,
      equipment,
      channel,
      duration,
    };
  } catch {
    throw error(503, 'Catalog unavailable');
  }
}

export async function loadCatalogPage(service: CatalogService): Promise<CatalogPageData> {
  try {
    const routines = await service.listPublishedRoutines();
    return { routines };
  } catch {
    throw error(503, 'Catalog unavailable');
  }
}

export async function loadRoutinePage(
  service: CatalogService,
  id: string,
): Promise<RoutinePageData> {
  let routine: CatalogRoutineDetail | null;
  try {
    routine = await service.getPublishedRoutine(id);
  } catch {
    throw error(503, 'Catalog unavailable');
  }
  if (!routine) {
    throw error(404, 'Not found');
  }
  return { routine };
}
