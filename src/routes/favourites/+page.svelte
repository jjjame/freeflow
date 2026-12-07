<script lang="ts">
  import { onMount } from 'svelte';
  import { getLocalStore, type FavouriteSnapshot } from '$lib/local-data';

  type Availability = 'available' | 'unavailable' | 'missing' | 'unknown';

  let favourites = $state<FavouriteSnapshot[]>([]);
  let availability = $state<Record<string, Availability>>({});
  let message = $state('');

  function unavailable(status: Availability | undefined): boolean {
    return status === 'unavailable' || status === 'missing';
  }

  async function loadAvailability(id: string): Promise<Availability> {
    try {
      const response = await fetch(`/api/routines/${encodeURIComponent(id)}/status`);
      if (!response.ok) {
        return 'unknown';
      }
      const body = (await response.json()) as { availability?: unknown };
      const status = body.availability;
      return status === 'available' || status === 'unavailable' || status === 'missing'
        ? status
        : 'unknown';
    } catch {
      return 'unknown';
    }
  }

  function removeFavourite(entry: FavouriteSnapshot): void {
    getLocalStore().removeFavourite(entry.id);
    favourites = favourites.filter((favourite) => favourite.id !== entry.id);
    message = `Removed ${entry.title} from favourites.`;
  }

  onMount(() => {
    favourites = getLocalStore().readFavourites();
    for (const favourite of favourites) {
      void loadAvailability(favourite.id).then((status) => {
        availability = { ...availability, [favourite.id]: status };
      });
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
      <li>
        <a href={`/routines/${favourite.id}`}>{favourite.title}</a>
        <span>{favourite.channel}</span>
        {#if unavailable(availability[favourite.id])}
          <span class="unavailable">Unavailable</span>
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
