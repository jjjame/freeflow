<script lang="ts">
  import { formatDuration } from '$lib/catalog';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
</script>

<svelte:head>
  <title>{data.routine.title} | Freeflow</title>
</svelte:head>

<h1>{data.routine.title}</h1>
{#if data.routine.sourceStatus === 'unavailable'}
  <p role="status">The source is currently unavailable.</p>
{/if}
<dl>
  <dt>Channel</dt>
  <dd>{data.routine.channel}</dd>
  <dt>Duration</dt>
  <dd>{formatDuration(data.routine.durationSeconds)}</dd>
</dl>
{#if data.routine.sourceStatus === 'unavailable'}
  <p><a href="/">Back to catalog</a></p>
{/if}
