import { env } from '$env/dynamic/private';
import { getCatalogService } from '$lib/server/catalog';
import { loadCatalogPage } from '$lib/server/catalog-page';
import { defaultDatabaseUrl } from '$lib/server/db/config';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () =>
  loadCatalogPage(getCatalogService(env.DATABASE_URL ?? defaultDatabaseUrl));
