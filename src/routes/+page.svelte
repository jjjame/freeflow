<script lang="ts">
  import { formatDuration } from '$lib/catalog';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  function nextPageHref(query: string, cursor: string): string {
    const params = new URLSearchParams({ cursor });
    if (query) {
      params.set('q', query);
    }
    return `/?${params.toString()}`;
  }

  const nextPage = $derived(data.nextCursor ? nextPageHref(data.query, data.nextCursor) : null);
  const statusText = $derived(
    `${data.totalCount} ${data.totalCount === 1 ? 'routine' : 'routines'}, ` +
      `page ${data.pageNumber} of ${data.pageCount}`,
  );
</script>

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
  </form>
</search>

<h2>Search results</h2>
<p role="status">{statusText}</p>

{#if data.queryError === 'too_long'}
  <p role="alert">Search is limited to 200 characters. Shorten your search and try again.</p>
{:else if data.routines.length === 0}
  <p>No routines found.</p>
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

  label {
    flex-basis: 100%;
  }

  input,
  button {
    font: inherit;
    min-block-size: 44px;
    padding: 0.5rem;
    box-sizing: border-box;
  }

  input {
    min-inline-size: 16rem;
    max-inline-size: 100%;
  }

  button {
    min-inline-size: 44px;
  }

  input:focus-visible,
  button:focus-visible {
    outline: 3px solid currentColor;
    outline-offset: 2px;
  }
</style>
