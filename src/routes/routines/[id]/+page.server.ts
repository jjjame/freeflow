import { env } from '$env/dynamic/private';
import { getCatalogService } from '$lib/server/catalog';
import { loadRoutinePage } from '$lib/server/catalog-page';
import { defaultDatabaseUrl } from '$lib/server/db/config';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params }) =>
  loadRoutinePage(getCatalogService(env.DATABASE_URL ?? defaultDatabaseUrl), params.id);
