<script lang="ts">
  let message = $state('');

  function clearBrowserData(): void {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('freeflow:')) {
        localStorage.removeItem(key);
      }
    }
    message = 'Cleared your Freeflow browser data.';
  }
</script>

<svelte:head>
  <title>Privacy and data requests | Freeflow</title>
</svelte:head>

<h1>Privacy and data requests</h1>

<p>Freeflow does not store public-user favourites on the server.</p>
<p>Preferences and recommendation history stay in your browser only.</p>
<p>Use the Clear my data button below to remove only this browser's Freeflow keys.</p>
<p>The button sends no request to the server.</p>
<p>You can also use your browser's clear browsing data or clear site data controls.</p>

<button type="button" onclick={clearBrowserData}>Clear my data</button>
<p role="status">{message}</p>

<style>
  button {
    box-sizing: border-box;
    cursor: pointer;
    font: inherit;
    font-size: max(1rem, 1em);
    min-height: 44px;
    min-width: 44px;
    padding: 0.5rem 1rem;
  }

  button:focus-visible {
    outline: 3px solid currentColor;
    outline-offset: 2px;
  }
</style>
