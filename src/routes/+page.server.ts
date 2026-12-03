import { getCatalogService } from '$lib/server/catalog';
import { loadCatalogPage } from '$lib/server/catalog-page';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) =>
  loadCatalogPage(getCatalogService(locals.databaseUrl, locals.databaseSsl));
