import type { CatalogRoutine, CatalogService } from '../catalog';

export type { CatalogRoutine, CatalogService };

export class CatalogUnavailableError extends Error {
  constructor() {
    super('Catalog unavailable');
    this.name = 'CatalogUnavailableError';
  }
}

export function getCatalogService(databaseUrl: string): CatalogService {
  void databaseUrl;
  throw new Error('not implemented');
}
