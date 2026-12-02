<script lang="ts">
  import { formatDuration } from '$lib/catalog';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
</script>

<svelte:head>
  <title>Routine catalog | Freeflow</title>
</svelte:head>

<h1>Routine catalog</h1>
<ul>
  {#each data.routines as routine (routine.id)}
    <li>
      <a href={`/routines/${routine.id}`}>{routine.title}</a>
      <span>{routine.channel}</span>
      <span>{formatDuration(routine.durationSeconds)}</span>
    </li>
  {/each}
</ul>
