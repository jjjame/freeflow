<script lang="ts">
  import type { Snippet } from 'svelte';
  import '../app.css';

  let { children }: { children: Snippet } = $props();
</script>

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
  <p><a href="/privacy/data-request">Privacy and data requests</a></p>
</footer>
