import { error } from '@sveltejs/kit';
import { getCatalogService } from '$lib/server/catalog';
import { loadCatalogSearchPage } from '$lib/server/catalog-page';
import { listTags } from '$lib/server/taxonomy';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
  const data = await loadCatalogSearchPage(
    getCatalogService(locals.databaseUrl, locals.databaseSsl),
    {
      query: url.searchParams.get('q'),
      cursor: url.searchParams.get('cursor'),
      body: url.searchParams.getAll('body'),
    },
  );
  const tags = await listTags(locals.databaseUrl, locals.databaseSsl).catch(() => {
    throw error(503, 'Catalog unavailable');
  });
  return {
    ...data,
    bodyFocusTags: tags.filter((tag) => tag.kind === 'body_focus'),
  };
};
