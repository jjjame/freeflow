import type { CatalogRoutine, CatalogService } from '../catalog';

export interface CatalogPageData {
  routines: CatalogRoutine[];
}

export interface RoutinePageData {
  routine: CatalogRoutine;
}

export async function loadCatalogPage(service: CatalogService): Promise<CatalogPageData> {
  void service;
  throw new Error('not implemented');
}

export async function loadRoutinePage(
  service: CatalogService,
  id: string,
): Promise<RoutinePageData> {
  void service;
  void id;
  throw new Error('not implemented');
}
