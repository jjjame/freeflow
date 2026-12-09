import { error } from '@sveltejs/kit';
import { listAllowlistedChannelOptions } from '$lib/server/catalog';
import { listTags } from '$lib/server/taxonomy';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  const [tags, channelOptions] = await Promise.all([
    listTags(locals.databaseUrl, locals.databaseSsl),
    listAllowlistedChannelOptions(locals.databaseUrl, locals.databaseSsl),
  ]).catch(() => {
    throw error(503, 'Catalog unavailable');
  });
  return {
    bodyFocusTags: tags.filter((tag) => tag.kind === 'body_focus'),
    disciplineTags: tags.filter((tag) => tag.kind === 'discipline'),
    experienceLevelTags: tags.filter((tag) => tag.kind === 'experience_level'),
    equipmentTags: tags.filter((tag) => tag.kind === 'equipment'),
    channelOptions,
  };
};
