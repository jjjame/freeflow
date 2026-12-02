import { error } from '@sveltejs/kit';
import type { CatalogRoutine, CatalogService } from '../catalog';

export interface CatalogPageData {
  routines: CatalogRoutine[];
}

export interface RoutinePageData {
  routine: CatalogRoutine;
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
