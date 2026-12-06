import { error } from '@sveltejs/kit';
import { normalizeFacetValues } from '$lib/catalog';
import { DURATION_RANGES } from '$lib/duration-ranges';
import { getCatalogService } from '$lib/server/catalog';
import { loadCatalogSearchPage } from '$lib/server/catalog-page';
import { listTags } from '$lib/server/taxonomy';
import type { PageServerLoad } from './$types';

function selectValidValues(
  values: string[],
  known: Set<string>,
): { valid: string[]; ignored: boolean } {
  const valid: string[] = [];
  let ignored = false;
  for (const value of normalizeFacetValues(values)) {
    if (known.has(value)) {
      valid.push(value);
    } else {
      ignored = true;
    }
  }
  return { valid, ignored };
}

export const load: PageServerLoad = async ({ locals, url }) => {
  const service = getCatalogService(locals.databaseUrl, locals.databaseSsl);
  const [tags, channelOptions] = await Promise.all([
    listTags(locals.databaseUrl, locals.databaseSsl),
    service.listChannelOptions(),
  ]).catch(() => {
    throw error(503, 'Catalog unavailable');
  });
  const bodyFocusTags = tags.filter((tag) => tag.kind === 'body_focus');
  const disciplineTags = tags.filter((tag) => tag.kind === 'discipline');
  const experienceLevelTags = tags.filter((tag) => tag.kind === 'experience_level');
  const equipmentTags = tags.filter((tag) => tag.kind === 'equipment');
  const facets = {
    body: selectValidValues(
      url.searchParams.getAll('body'),
      new Set(bodyFocusTags.map((tag) => tag.slug)),
    ),
    duration: selectValidValues(
      url.searchParams.getAll('duration'),
      new Set(DURATION_RANGES.map((range) => range.id)),
    ),
    discipline: selectValidValues(
      url.searchParams.getAll('discipline'),
      new Set(disciplineTags.map((tag) => tag.slug)),
    ),
    level: selectValidValues(
      url.searchParams.getAll('level'),
      new Set(experienceLevelTags.map((tag) => tag.slug)),
    ),
    equipment: selectValidValues(
      url.searchParams.getAll('equipment'),
      new Set(equipmentTags.map((tag) => tag.slug)),
    ),
    channel: selectValidValues(
      url.searchParams.getAll('channel'),
      new Set(channelOptions.map((option) => option.id)),
    ),
  };
  const data = await loadCatalogSearchPage(service, {
    query: url.searchParams.get('q'),
    cursor: url.searchParams.get('cursor'),
    body: facets.body.valid,
    duration: facets.duration.valid,
    discipline: facets.discipline.valid,
    level: facets.level.valid,
    equipment: facets.equipment.valid,
    channel: facets.channel.valid,
  });
  const ignoredFilters: string[] = [];
  if (facets.body.ignored) ignoredFilters.push('body');
  if (facets.duration.ignored) ignoredFilters.push('duration');
  if (facets.discipline.ignored) ignoredFilters.push('discipline');
  if (facets.level.ignored) ignoredFilters.push('experience level');
  if (facets.equipment.ignored) ignoredFilters.push('equipment');
  if (facets.channel.ignored) ignoredFilters.push('channel');
  return {
    ...data,
    bodyFocusTags,
    disciplineTags,
    experienceLevelTags,
    equipmentTags,
    channelOptions,
    ignoredFilters,
  };
};
