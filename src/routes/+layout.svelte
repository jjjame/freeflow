<script lang="ts">
  import type { Snippet } from 'svelte';
  import '../app.css';

  let { children }: { children: Snippet } = $props();
</script>

<svelte:head>
  <title>Freeflow</title>
</svelte:head>

<header>
  <nav aria-label="Primary">
    <a href="/">Freeflow</a>
  </nav>
</header>
<main>
  {@render children()}
</main>
<footer>
  <p>Freeflow</p>
</footer>
