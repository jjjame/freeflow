<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import { getLocalStore } from '$lib/local-data';
  import '../app.css';

  let { children }: { children: Snippet } = $props();
  let persistent = $state(true);
  let online = $state(true);
  let connectionMessage = $state('');

  function retryConnection() {
    if (navigator.onLine) {
      online = true;
      connectionMessage = 'You are online again.';
      return;
    }
    connectionMessage =
      'You are still offline. The catalog and video need an internet connection and are not available offline.';
  }

  onMount(() => {
    const store = getLocalStore();
    persistent = store.isPersistent();
    const unsubscribe = store.subscribeToPersistence((value) => {
      persistent = value;
    });
    online = navigator.onLine;
    const updateConnection = () => {
      const isOnline = navigator.onLine;
      if (isOnline === online) {
        return;
      }
      online = isOnline;
      connectionMessage = isOnline ? 'You are online again.' : '';
    };
    window.addEventListener('online', updateConnection);
    window.addEventListener('offline', updateConnection);
    const connectionCheck = setInterval(updateConnection, 1000);
    return () => {
      unsubscribe();
      clearInterval(connectionCheck);
      window.removeEventListener('online', updateConnection);
      window.removeEventListener('offline', updateConnection);
    };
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
  {#if !online}
    <div role="alert">
      <p>The catalog and video need an internet connection and are not available offline.</p>
      <button type="button" onclick={retryConnection}>Retry connection</button>
    </div>
  {/if}
  {#if connectionMessage}
    <p role="status">{connectionMessage}</p>
  {/if}
</header>
<main>
  {@render children()}
</main>
<footer>
  <p>Freeflow</p>
  <p><a href="/privacy/data-request">Privacy and data requests</a></p>
</footer>

<style>
  button {
    box-sizing: border-box;
    cursor: pointer;
    font: inherit;
    font-size: max(1rem, 1em);
    min-block-size: 44px;
    min-inline-size: 44px;
    padding: 0.5rem 1rem;
  }

  button:focus-visible {
    outline: 3px solid currentColor;
    outline-offset: 2px;
  }
</style>
