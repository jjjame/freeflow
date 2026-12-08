<script lang="ts">
  import { getLocalStore } from '$lib/local-data';

  let message = $state('');

  function clearBrowserData(): void {
    getLocalStore().clearProductData();
    message = 'Cleared your Freeflow browser data.';
  }
</script>

<svelte:head>
  <title>Privacy and data requests | Freeflow</title>
</svelte:head>

<h1>Privacy and data requests</h1>

<p>Freeflow does not store public-user favourites on the server.</p>
<p>Preferences, the daily selection and recommendation history stay in your browser only.</p>
<p>Use the Clear my data button below to remove only this browser's Freeflow keys.</p>
<p>The button sends no request to the server.</p>
<p>You can also use your browser's clear browsing data or clear site data controls.</p>

<section>
  <h2>What stays in your browser</h2>
  <p>Freeflow keeps these browser-local values:</p>
  <ul>
    <li><code>freeflow:favourites</code> stores the routines you add to favourites.</li>
    <li><code>freeflow:preferences</code> stores your saved daily preferences.</li>
    <li><code>freeflow:daily-selection</code> stores your current daily routine choice.</li>
    <li><code>freeflow:recommendation-history</code> stores the routines shown to you recently.</li>
  </ul>
  <p>This data stays in your browser. Freeflow needs no account, sign-in or login.</p>
</section>

<section>
  <h2>YouTube playback and Google</h2>
  <p>Playback is privacy-enhanced and uses the official embed from youtube-nocookie.com.</p>
  <p>
    Clicking Play loads the official embed. Google and YouTube may receive browser and network
    information, including the video request.
  </p>
</section>

<section>
  <h2>Analytics and telemetry</h2>
  <p>
    Freeflow uses no custom product analytics. Server-side operational error reporting to Sentry
    records only error diagnostics. It excludes preferences, favourites, daily selection,
    recommendation history, search text, cookies, account details, admin request bodies, passwords,
    API keys and DSNs. Freeflow has no session replay, no user feedback, no profiling, no custom
    analytics events and no client breadcrumbs containing DOM or interaction data.
  </p>
</section>

<section>
  <h2>Installation</h2>
  <p>Installation does not add an offline catalog or offline video.</p>
  <p>The catalog and video need an internet connection and are not available offline.</p>
</section>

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
