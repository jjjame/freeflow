<script lang="ts">
  import { buildCatalogSearchHref, formatDuration, type CatalogChannelOption } from '$lib/catalog';
  import { DURATION_RANGES } from '$lib/duration-ranges';
  import type { Tag } from '$lib/taxonomy';
  import type { PageData } from './$types';

  interface BodyTagNode extends Tag {
    children: BodyTagNode[];
  }

  let { data }: { data: PageData } = $props();

  function buildBodyTagTree(tags: Tag[]): BodyTagNode[] {
    const nodes = new Map<string, BodyTagNode>(
      tags.map((tag): [string, BodyTagNode] => [tag.id, { ...tag, children: [] }]),
    );
    const roots: BodyTagNode[] = [];
    for (const tag of tags) {
      const node = nodes.get(tag.id);
      if (!node) {
        continue;
      }
      const parent = tag.parentId ? nodes.get(tag.parentId) : undefined;
      if (parent) {
        parent.children.push(node);
      } else {
        roots.push(node);
      }
    }
    return roots;
  }

  const bodyTags = $derived(buildBodyTagTree(data.bodyFocusTags));
  const nextPage = $derived(
    data.nextCursor
      ? buildCatalogSearchHref({
          query: data.query,
          body: data.body,
          discipline: data.discipline,
          level: data.level,
          equipment: data.equipment,
          channel: data.channel,
          duration: data.duration,
          cursor: data.nextCursor,
        })
      : null,
  );
  const clearFiltersHref = $derived(buildCatalogSearchHref({ query: data.query, body: [] }));
  const filtersActive = $derived(
    data.body.length > 0 ||
      data.discipline.length > 0 ||
      data.level.length > 0 ||
      data.equipment.length > 0 ||
      data.channel.length > 0 ||
      data.duration.length > 0,
  );
  const statusText = $derived(
    `${data.totalCount} ${data.totalCount === 1 ? 'routine' : 'routines'}, ` +
      `page ${data.pageNumber} of ${data.pageCount}`,
  );
</script>

{#snippet bodyTagNode(tag: BodyTagNode)}
  <li role="listitem">
    <input
      id={`body-${tag.id}`}
      type="checkbox"
      name="body"
      value={tag.slug}
      checked={data.body.includes(tag.slug)}
    />
    <label for={`body-${tag.id}`}>{tag.name}</label>
    {#if tag.children.length > 0}
      <ul role="list">
        {#each tag.children as child (child.id)}
          {@render bodyTagNode(child)}
        {/each}
      </ul>
    {/if}
  </li>
{/snippet}

{#snippet tagFacet(legend: string, param: string, tags: Tag[], selected: string[])}
  <fieldset>
    <legend>{legend}</legend>
    <ul role="list">
      {#each tags as tag (tag.id)}
        <li role="listitem">
          <input
            id={`${param}-${tag.id}`}
            type="checkbox"
            name={param}
            value={tag.slug}
            checked={selected.includes(tag.slug)}
          />
          <label for={`${param}-${tag.id}`}>{tag.name}</label>
        </li>
      {/each}
    </ul>
  </fieldset>
{/snippet}

{#snippet channelFacet(options: CatalogChannelOption[], selected: string[])}
  <fieldset>
    <legend>Channel</legend>
    <ul role="list">
      {#each options as option (option.id)}
        <li role="listitem">
          <input
            id={`channel-${option.id}`}
            type="checkbox"
            name="channel"
            value={option.id}
            checked={selected.includes(option.id)}
          />
          <label for={`channel-${option.id}`}>{option.displayName}</label>
        </li>
      {/each}
    </ul>
  </fieldset>
{/snippet}

<svelte:head>
  <title>Routine catalog | Freeflow</title>
</svelte:head>

<h1>Routine catalog</h1>

<search role="search">
  <form action="/" method="get">
    <label for="search-routines">Search routines</label>
    <input
      id="search-routines"
      name="q"
      type="search"
      value={data.query}
      autocapitalize="none"
      autocomplete="off"
      autocorrect="off"
      spellcheck="false"
    />
    <button type="submit">Search</button>
    <fieldset>
      <legend>Body focus</legend>
      <ul role="list">
        {#each bodyTags as tag (tag.id)}
          {@render bodyTagNode(tag)}
        {/each}
      </ul>
    </fieldset>
    <fieldset>
      <legend>Duration</legend>
      <ul role="list">
        {#each DURATION_RANGES as range (range.id)}
          <li role="listitem">
            <input
              id={`duration-${range.id}`}
              type="checkbox"
              name="duration"
              value={range.id}
              checked={data.duration.includes(range.id)}
            />
            <label for={`duration-${range.id}`}>{range.label}</label>
          </li>
        {/each}
      </ul>
    </fieldset>
    {@render tagFacet('Discipline', 'discipline', data.disciplineTags, data.discipline)}
    {@render tagFacet('Experience level', 'level', data.experienceLevelTags, data.level)}
    {@render tagFacet('Equipment', 'equipment', data.equipmentTags, data.equipment)}
    {@render channelFacet(data.channelOptions, data.channel)}
  </form>
</search>

{#if filtersActive}
  <p><a href={clearFiltersHref}>Clear filters</a></p>
{/if}

<h2>Search results</h2>
<p role="status">{statusText}</p>

{#if data.ignoredFilters.length > 0}
  <p role="status">
    Some URL filters were ignored because they are invalid or no longer available:
    {data.ignoredFilters.join(', ')}.
  </p>
{/if}

{#if data.queryError === 'too_long'}
  <p role="alert">Search is limited to 200 characters. Shorten your search and try again.</p>
{:else if data.routines.length === 0}
  <p>No routines found for the selected search and filters.</p>
  <a href="/">Clear search</a>
{:else}
  <ul>
    {#each data.routines as routine (routine.id)}
      <li>
        <a href={`/routines/${routine.id}`}>{routine.title}</a>
        <span>{routine.channel}</span>
        <span>{formatDuration(routine.durationSeconds)}</span>
      </li>
    {/each}
  </ul>
  {#if nextPage}
    <nav aria-label="Search results pages">
      <a href={nextPage}>Next page</a>
    </nav>
  {/if}
{/if}

<style>
  search {
    display: block;
    margin-block-end: 1.5rem;
  }

  form {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 0.5rem;
  }

  form > label {
    flex-basis: 100%;
  }

  input,
  button {
    font: inherit;
    font-size: max(1rem, 1em);
    min-block-size: 44px;
    padding: 0.5rem;
    box-sizing: border-box;
  }

  input[type='search'] {
    min-inline-size: 16rem;
    max-inline-size: 100%;
  }

  input[type='checkbox'] {
    block-size: 1.5rem;
    flex: none;
    inline-size: 1.5rem;
    margin: 0;
    min-block-size: 1.5rem;
    padding: 0;
  }

  button {
    min-inline-size: 44px;
  }

  fieldset {
    border: 0;
    flex-basis: 100%;
    margin: 0;
    min-inline-size: 0;
    padding: 0;
  }

  legend {
    font-weight: 600;
    margin-block-end: 0.25rem;
  }

  fieldset ul {
    gap: 0;
    list-style: none;
    padding-left: 0;
  }

  fieldset ul ul {
    padding-inline-start: 1.5rem;
  }

  fieldset label {
    display: inline-flex;
    align-items: center;
    min-block-size: 44px;
  }

  input:focus-visible,
  button:focus-visible {
    outline: 3px solid currentColor;
    outline-offset: 2px;
  }
</style>
