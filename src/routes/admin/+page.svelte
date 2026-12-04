<script lang="ts">
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
</script>

<svelte:head>
  <title>Admin | Freeflow</title>
</svelte:head>

<h1>Admin</h1>
<p>{data.admin?.email}</p>
<form method="post" action="/admin/logout">
  <button type="submit">Sign out</button>
</form>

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
</style>
