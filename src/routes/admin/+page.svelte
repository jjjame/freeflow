<script lang="ts">
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
</script>

<svelte:head>
  <title>Admin | Freeflow</title>
</svelte:head>

<h1>Admin</h1>
<p><a href="/admin/taxonomy">Taxonomy</a></p>
<p><a href="/admin/channels">Channels</a></p>
<p><a href="/admin/imports">Import runs</a></p>
<p><a href="/admin/routines">Routines</a></p>
<p><a href="/admin/retention">Retention</a></p>
<section>
  <h2>Session</h2>
  <dl>
    <dt>Signed in as</dt>
    <dd>{data.admin?.email}</dd>
    <dt>Session started</dt>
    <dd><time datetime={data.admin?.createdAt}>{data.admin?.createdAt}</time></dd>
    <dt>Session expires</dt>
    <dd><time datetime={data.admin?.expiresAt}>{data.admin?.expiresAt}</time></dd>
    <dt>Session identifier</dt>
    <dd>{data.admin ? data.admin.sessionId.slice(0, 8) : ''}</dd>
    <dt>Absolute lifetime</dt>
    <dd>12 hours</dd>
    <dt>Cookie</dt>
    <dd>HttpOnly; SameSite=Lax; Secure on HTTPS</dd>
  </dl>
</section>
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
