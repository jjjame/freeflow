<script lang="ts">
  import { formatDuration } from '$lib/catalog';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  function titleFor(title: string, id: string): string {
    return title.trim() || `Untitled draft ${id}`;
  }
</script>

<svelte:head>
  <title>Routines | Freeflow</title>
</svelte:head>

<h1>Routines</h1>

<ul>
  {#each data.routines as routine (routine.id)}
    <li>
      <a href={`/admin/routines/${routine.id}`}>{titleFor(routine.title, routine.id)}</a>
      <p>Status: {routine.status}</p>
      <p>Version: {routine.version}</p>
      <p>Channel: {routine.channelName}</p>
      <p>Duration: {formatDuration(routine.durationSeconds)}</p>
      <p>General pool: {routine.generalDaily ? 'Yes' : 'No'}</p>
    </li>
  {/each}
</ul>
