import { getCatalogService } from '$lib/server/catalog';
import { loadCatalogSearchPage } from '$lib/server/catalog-page';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) =>
  loadCatalogSearchPage(getCatalogService(locals.databaseUrl, locals.databaseSsl), {
    query: url.searchParams.get('q'),
    cursor: url.searchParams.get('cursor'),
  });
