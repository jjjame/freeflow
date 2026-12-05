import { error } from '@sveltejs/kit';
import {
  parseSearchQuery,
  type CatalogRoutine,
  type CatalogSearchResult,
  type CatalogService,
} from '../catalog';

export interface CatalogPageData {
  routines: CatalogRoutine[];
}

export interface RoutinePageData {
  routine: CatalogRoutine;
}

export interface CatalogSearchPageOptions {
  query?: string | null;
  cursor?: string | null;
  body?: string[];
}

export interface CatalogSearchPageData extends CatalogSearchResult {
  query: string;
  queryError: 'too_long' | null;
  body: string[];
}

export async function loadCatalogSearchPage(
  service: CatalogService,
  options: CatalogSearchPageOptions = {},
): Promise<CatalogSearchPageData> {
  const parsed = parseSearchQuery(options.query);
  const body = options.body ?? [];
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
    };
  }
  try {
    const result = await service.searchPublishedRoutines(parsed.text, options.cursor, body);
    return { ...result, query: parsed.text, queryError: null, body };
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
  let routine: CatalogRoutine | null;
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
