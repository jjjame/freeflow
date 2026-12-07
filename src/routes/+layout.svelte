<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import { getLocalStore } from '$lib/local-data';
  import '../app.css';

  let { children }: { children: Snippet } = $props();
  let persistent = $state(true);

  onMount(() => {
    const store = getLocalStore();
    persistent = store.isPersistent();
    return store.subscribeToPersistence((value) => {
      persistent = value;
    });
  });
</script>

<header>
  <nav aria-label="Primary">
    <a href="/">Freeflow</a>
    <a href="/daily">Daily</a>
    <a href="/favourites">Favourites</a>
  </nav>
  {#if !persistent}
    <p role="status">Personal changes cannot be saved because browser storage is unavailable.</p>
  {/if}
</header>
<main>
  {@render children()}
</main>
<footer>
  <p>Freeflow</p>
  <p><a href="/privacy/data-request">Privacy and data requests</a></p>
</footer>
