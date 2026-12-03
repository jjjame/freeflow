<script lang="ts">
  import { page } from '$app/state';

  const heading = $derived(
    page.status === 404
      ? 'Page not found'
      : page.status === 503
        ? 'Catalog unavailable'
        : 'Something went wrong',
  );
  const message = $derived(
    page.status === 404
      ? 'The page you requested does not exist.'
      : page.status === 503
        ? 'The catalog is temporarily unavailable. Please try again.'
        : 'Please try again.',
  );
</script>

<svelte:head>
  <title>{heading} | Freeflow</title>
</svelte:head>

<h1>{heading}</h1>
<p>{message}</p>
{#if page.status === 503}
  <a href={page.url.pathname}>Retry</a>
{/if}
<a href="/">Return to catalog</a>
