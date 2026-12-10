<script lang="ts">
  import { onMount } from 'svelte';
  import { getLocalStore, type FavouriteSnapshot } from '$lib/local-data';

  type Availability = 'available' | 'unavailable' | 'missing';
  type EntryState = Availability | 'pending' | 'error';

  let favourites = $state<FavouriteSnapshot[]>([]);
  let statuses = $state<Record<string, EntryState>>({});
  let message = $state('');

  async function loadAvailability(id: string): Promise<Availability | 'error'> {
    try {
      const response = await fetch(`/api/routines/${encodeURIComponent(id)}/status`);
      if (!response.ok) {
        return 'error';
      }
      const body = (await response.json()) as { availability?: unknown };
      const status = body.availability;
      return status === 'available' || status === 'unavailable' || status === 'missing'
        ? status
        : 'error';
    } catch {
      return 'error';
    }
  }

  async function refresh(id: string): Promise<void> {
    statuses = { ...statuses, [id]: 'pending' };
    statuses = { ...statuses, [id]: await loadAvailability(id) };
  }

  function removeFavourite(entry: FavouriteSnapshot): void {
    getLocalStore().removeFavourite(entry.id);
    favourites = favourites.filter((favourite) => favourite.id !== entry.id);
    message = `Removed ${entry.title} from favourites.`;
  }

  onMount(() => {
    favourites = getLocalStore().readFavourites();
    for (const favourite of favourites) {
      void refresh(favourite.id);
    }
  });
</script>

<svelte:head>
  <title>Favourites | Freeflow</title>
</svelte:head>

<h1>Favourites</h1>

<p role="status">{message}</p>

{#if favourites.length === 0}
  <p>
    No favourites saved yet.
    <a href="/">Browse the routine catalog</a>
  </p>
{:else}
  <ul role="list">
    {#each favourites as favourite (favourite.id)}
      {@const status = statuses[favourite.id] ?? 'pending'}
      <li>
        {#if status === 'available' || status === 'unavailable'}
          <a href={`/routines/${favourite.id}`}>{favourite.title}</a>
        {:else}
          <span>{favourite.title}</span>
        {/if}
        <span>{favourite.channel}</span>
        {#if status === 'unavailable'}
          <span class="unavailable">Unavailable</span>
        {:else if status === 'missing'}
          <p role="alert">This routine is no longer available.</p>
        {:else if status === 'error'}
          <p role="alert">Could not check this routine. Try again.</p>
          <button type="button" onclick={() => refresh(favourite.id)}>
            Retry {favourite.title}
          </button>
        {/if}
        <button type="button" onclick={() => removeFavourite(favourite)}>
          Remove {favourite.title}
        </button>
      </li>
    {/each}
  </ul>
{/if}

<style>
  li {
    align-items: center;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  button {
    box-sizing: border-box;
    cursor: pointer;
    font: inherit;
    font-size: max(1rem, 1em);
    min-height: 44px;
    min-width: 44px;
    max-width: 100%;
    overflow-wrap: anywhere;
    padding: 0.5rem 1rem;
  }

  .unavailable {
    font-weight: 600;
  }
</style>
