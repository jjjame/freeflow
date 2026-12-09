import { getCatalogService } from '$lib/server/catalog';
import { loadRoutinePage } from '$lib/server/catalog-page';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) =>
  loadRoutinePage(getCatalogService(locals.databaseUrl, locals.databaseSsl), params.id);
