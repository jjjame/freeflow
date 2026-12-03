<script lang="ts">
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
</script>

<svelte:head>
  <title>{data.routine.title} | Freeflow</title>
</svelte:head>

<h1>{data.routine.title}</h1>
<dl>
  <dt>Channel</dt>
  <dd>{data.routine.channel}</dd>
</dl>
