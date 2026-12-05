import { error } from '@sveltejs/kit';
import { getCatalogService } from '$lib/server/catalog';
import { loadCatalogSearchPage } from '$lib/server/catalog-page';
import { listTags } from '$lib/server/taxonomy';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
  const service = getCatalogService(locals.databaseUrl, locals.databaseSsl);
  const data = await loadCatalogSearchPage(service, {
    query: url.searchParams.get('q'),
    cursor: url.searchParams.get('cursor'),
    body: url.searchParams.getAll('body'),
    discipline: url.searchParams.getAll('discipline'),
    level: url.searchParams.getAll('level'),
    equipment: url.searchParams.getAll('equipment'),
    channel: url.searchParams.getAll('channel'),
    duration: url.searchParams.getAll('duration'),
  });
  const [tags, channelOptions] = await Promise.all([
    listTags(locals.databaseUrl, locals.databaseSsl),
    service.listChannelOptions(),
  ]).catch(() => {
    throw error(503, 'Catalog unavailable');
  });
  return {
    ...data,
    bodyFocusTags: tags.filter((tag) => tag.kind === 'body_focus'),
    disciplineTags: tags.filter((tag) => tag.kind === 'discipline'),
    experienceLevelTags: tags.filter((tag) => tag.kind === 'experience_level'),
    equipmentTags: tags.filter((tag) => tag.kind === 'equipment'),
    channelOptions,
  };
};
