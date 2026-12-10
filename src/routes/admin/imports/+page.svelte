<script lang="ts">
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let backfill = $derived(form && 'backfill' in form ? form.backfill : null);
  let message = $derived(form && 'message' in form ? form.message : null);

  const tableRegionAttributes: Record<string, string> = {
    role: 'region',
    'aria-labelledby': 'import-runs-caption',
    tabindex: '0',
  };

  function statusLabel(status: string): string {
    switch (status) {
      case 'completed':
        return 'Completed';
      case 'failed':
        return 'Failed';
      case 'running':
        return 'Running';
      case 'skipped':
        return 'Skipped (already running)';
      default:
        return status;
    }
  }
</script>

<svelte:head>
  <title>Import runs | Freeflow</title>
</svelte:head>

<h1>Import runs</h1>

<p><a href="/admin">Back to admin</a></p>

<section aria-labelledby="source-availability-heading">
  <h2 id="source-availability-heading">Source availability</h2>
  <dl>
    <dt>Available</dt>
    <dd>{data.sourceCounts.available}</dd>
    <dt>Unavailable</dt>
    <dd>{data.sourceCounts.unavailable}</dd>
  </dl>
</section>

<section aria-labelledby="tag-backfill-heading">
  <h2 id="tag-backfill-heading">Tag backfill</h2>
  <p>Adds matched tags to drafts and creates reviewable proposals for published routines.</p>
  <form method="post" action="?/backfill" aria-labelledby="tag-backfill-heading">
    <button type="submit" class="backfill-submit">Run tag backfill</button>
  </form>
  {#if message}
    <p role="alert">{message}</p>
  {/if}
  {#if backfill}
    {#if backfill.status === 'skipped'}
      <p>Backfill already running.</p>
    {:else}
      <dl>
        <dt>Routines processed</dt>
        <dd>{backfill.routinesProcessed}</dd>
        <dt>Routines failed</dt>
        <dd>{backfill.routinesFailed}</dd>
        <dt>Drafts updated</dt>
        <dd>{backfill.draftsUpdated}</dd>
        <dt>Draft tags added</dt>
        <dd>{backfill.draftTagsAdded}</dd>
        <dt>Published routines proposed</dt>
        <dd>{backfill.publishedRoutinesProposed}</dd>
        <dt>Published proposals created</dt>
        <dd>{backfill.publishedProposalsCreated}</dd>
      </dl>
    {/if}
  {/if}
</section>

<div class="table-wrapper" {...tableRegionAttributes}>
  <table>
    <caption id="import-runs-caption">Recent import runs and source-item issues</caption>
    <thead>
      <tr>
        <th scope="col">Run</th>
        <th scope="col">Channel</th>
        <th scope="col">Status</th>
        <th scope="col">Started</th>
        <th scope="col">Finished</th>
        <th scope="col">Source-item issues</th>
      </tr>
    </thead>
    <tbody>
      {#each data.runs as run (run.id)}
        <tr>
          <th scope="row">Run {run.id.slice(0, 8)}</th>
          <td>{run.channelName ?? 'Sync-wide'}</td>
          <td>{statusLabel(run.status)}</td>
          <td><time datetime={run.startedAt}>{run.startedAt}</time></td>
          <td>
            {#if run.finishedAt}
              <time datetime={run.finishedAt}>{run.finishedAt}</time>
            {:else}
              Not finished
            {/if}
          </td>
          <td>
            {#if run.issues.length > 0}
              <ul>
                {#each run.issues as issue}
                  <li>{issue.sourceItemId} ({issue.reasonCode})</li>
                {/each}
              </ul>
            {:else}
              None
            {/if}
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
</div>

<style>
  .backfill-submit {
    min-block-size: 44px;
    min-inline-size: 44px;
    padding: 0.5rem 1rem;
  }

  .backfill-submit:focus-visible {
    outline: 3px solid currentColor;
    outline-offset: 2px;
  }

  .table-wrapper {
    container-type: inline-size;
    max-inline-size: 100%;
    overflow: auto;
  }

  .table-wrapper:focus-visible {
    outline: 3px solid currentColor;
    outline-offset: 2px;
  }

  table {
    border-collapse: collapse;
    inline-size: 100%;
  }

  caption {
    font-weight: 600;
    padding: 0.5rem;
    text-align: start;
  }

  thead {
    background: white;
    position: sticky;
    inset-block-start: 0;
    z-index: 1;
  }

  th,
  td {
    border: 1px solid currentColor;
    padding: 0.5rem;
    text-align: start;
    vertical-align: top;
  }

  ul {
    margin: 0;
    padding-inline-start: 1.25rem;
  }
</style>
