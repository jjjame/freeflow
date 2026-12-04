import { error } from '@sveltejs/kit';
import type { CatalogRoutine, CatalogSearchResult, CatalogService } from '../catalog';

export interface CatalogPageData {
  routines: CatalogRoutine[];
}

export interface RoutinePageData {
  routine: CatalogRoutine;
}

export interface CatalogSearchPageOptions {
  query?: string | null;
  cursor?: string | null;
}

export interface CatalogSearchPageData extends CatalogSearchResult {
  query: string;
  queryError: 'too_long' | null;
}

export async function loadCatalogSearchPage(
  service: CatalogService,
  options: CatalogSearchPageOptions = {},
): Promise<CatalogSearchPageData> {
  void service;
  void options;
  throw new Error('not implemented');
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
