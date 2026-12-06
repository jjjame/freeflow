<script lang="ts">
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let errorMessage = $derived(form && 'message' in form ? form.message : null);
  let errorFieldId = $derived(form && 'fieldId' in form ? form.fieldId : null);
  let summary = $derived(form && 'summary' in form ? form.summary : null);
  let exported = $derived(form && 'exported' in form ? form.exported : null);

  function invalid(fieldId: string): 'true' | undefined {
    return errorFieldId === fieldId ? 'true' : undefined;
  }

  function describedBy(fieldId: string): string | undefined {
    return errorFieldId === fieldId ? 'retention-error' : undefined;
  }

  $effect(() => {
    if (!errorMessage) {
      return;
    }
    document.getElementById(errorFieldId ?? 'retention-error')?.focus();
  });
</script>

<svelte:head>
  <title>Retention and data requests | Freeflow</title>
</svelte:head>

<h1>Retention and data requests</h1>

{#if errorMessage}
  <p id="retention-error" role="alert" tabindex="-1">{errorMessage}</p>
{/if}

<section aria-labelledby="policy-heading">
  <h2 id="policy-heading">Retention policy</h2>
  <p>Audit events older than the 90-day cutoff are deleted.</p>
  <p>Events exactly at the boundary are retained.</p>
  <p>Newer events stay unchanged.</p>
  <p>Catalog rows stay unchanged.</p>
  <p>Disabled administrators last updated before the cutoff are anonymised.</p>
  <p>They remain disabled, without restoring access.</p>
  <p>Active administrators stay intact.</p>
  <p>Older than the cutoff means strictly before it.</p>
  <dl>
    <dt>Audit events older than the cutoff</dt>
    <dd>{data.preview.olderThanCutoff}</dd>
    <dt>Audit events exactly at the boundary</dt>
    <dd>{data.preview.atCutoff}</dd>
    <dt>Audit events newer than the cutoff</dt>
    <dd>{data.preview.newerThanCutoff}</dd>
    <dt>Disabled administrators past the window</dt>
    <dd>{data.preview.disabledAdminsPastWindow}</dd>
    <dt>Disabled administrators within the window</dt>
    <dd>{data.preview.disabledAdminsWithinWindow}</dd>
    <dt>Active administrators</dt>
    <dd>{data.preview.activeAdmins}</dd>
  </dl>
</section>

{#if summary}
  {#if summary.kind === 'purge'}
    <div role="status" tabindex="-1" class="status">
      <p>Purge complete.</p>
      <p>Deleted {summary.deleted} audit events older than {summary.cutoff}.</p>
      <p>Retained {summary.boundaryRetained} boundary events.</p>
      <p>{summary.newer} newer events unchanged.</p>
      <p>Anonymised {summary.anonymisedAdmins} disabled administrators.</p>
      <p>{summary.activeAdmins} active administrators stay intact.</p>
      <p>Audit action retention.purge recorded.</p>
    </div>
  {:else if summary.kind === 'verification'}
    <div role="status" tabindex="-1" class="status">
      <p>Verification status: {summary.status}.</p>
      <p>Boundary retained: {summary.boundaryRetained ? 'yes' : 'no'}.</p>
      <p>Older deleted: {summary.olderDeleted ? 'yes' : 'no'}.</p>
      <p>Newer unchanged: {summary.newerUnchanged ? 'yes' : 'no'}.</p>
      <p>Catalog unchanged: {summary.catalogUnchanged ? 'yes' : 'no'}.</p>
      <p>Active admin intact: {summary.activeAdminIntact ? 'yes' : 'no'}.</p>
      <p>Disabled admin anonymised: {summary.disabledAdminAnonymised ? 'yes' : 'no'}.</p>
      <p>Audit action retention.verification recorded.</p>
    </div>
  {:else if summary.kind === 'export'}
    <div role="status" tabindex="-1" class="status">
      <p>Export complete. Audit action retention.admin.export recorded.</p>
    </div>
  {:else}
    <div role="status" tabindex="-1" class="status">
      <p>Deletion complete. Administrator anonymised, sessions revoked and credentials removed.</p>
      <p>Audit action retention.admin.deletion recorded.</p>
    </div>
  {/if}
{/if}

{#if exported}
  <section aria-labelledby="export-result-heading">
    <h2 id="export-result-heading">Exported administrator data</h2>
    <p>Target email: {exported.user.email}</p>
    <p>Target user identifier: {exported.user.id}</p>
    <pre>{JSON.stringify(exported, null, 2)}</pre>
  </section>
{/if}

<section aria-labelledby="purge-heading">
  <h2 id="purge-heading">Run retention purge</h2>
  <form method="post" action="?/purge" aria-labelledby="purge-heading">
    <fieldset>
      <legend>Run retention purge</legend>
      <p>Delete audit events older than 90 days and anonymise administrators past the window.</p>
      <button type="submit">Run purge</button>
    </fieldset>
  </form>
</section>

<section aria-labelledby="verify-heading">
  <h2 id="verify-heading">Verify retention boundaries</h2>
  <form method="post" action="?/verify" aria-labelledby="verify-heading">
    <fieldset>
      <legend>Verify retention boundaries</legend>
      <p>Prove the boundary, catalog and administrator outcomes.</p>
      <p>The synthetic rows are rolled back.</p>
      <button type="submit">Verify boundaries</button>
    </fieldset>
  </form>
</section>

<section aria-labelledby="export-heading">
  <h2 id="export-heading">Verified administrator export</h2>
  <form method="post" action="?/export" aria-labelledby="export-heading">
    <fieldset>
      <legend>Verified administrator export</legend>
      <div class="field">
        <label for="export-email">Target admin email</label>
        <input
          id="export-email"
          name="email"
          type="email"
          required
          autocomplete="off"
          autocapitalize="none"
          autocorrect="off"
          spellcheck="false"
          aria-invalid={invalid('export-email')}
          aria-describedby={describedBy('export-email')}
        />
      </div>
      <div class="field">
        <label for="export-reference">Request reference</label>
        <input
          id="export-reference"
          name="requestReference"
          type="text"
          required
          autocomplete="off"
          autocapitalize="none"
          autocorrect="off"
          spellcheck="false"
          aria-invalid={invalid('export-reference')}
          aria-describedby={describedBy('export-reference')}
        />
      </div>
      <div class="checkbox">
        <input
          id="export-confirmed"
          name="confirmed"
          type="checkbox"
          required
          aria-invalid={invalid('export-confirmed')}
          aria-describedby={describedBy('export-confirmed')}
        />
        <label for="export-confirmed">I verified this request</label>
      </div>
      <button type="submit">Export administrator data</button>
    </fieldset>
  </form>
</section>

<section aria-labelledby="delete-heading">
  <h2 id="delete-heading">Verified administrator deletion</h2>
  <form method="post" action="?/delete" aria-labelledby="delete-heading">
    <fieldset>
      <legend>Verified administrator deletion</legend>
      <div class="field">
        <label for="delete-email">Target admin email</label>
        <input
          id="delete-email"
          name="email"
          type="email"
          required
          autocomplete="off"
          autocapitalize="none"
          autocorrect="off"
          spellcheck="false"
          aria-invalid={invalid('delete-email')}
          aria-describedby={describedBy('delete-email')}
        />
      </div>
      <div class="field">
        <label for="delete-reference">Request reference</label>
        <input
          id="delete-reference"
          name="requestReference"
          type="text"
          required
          autocomplete="off"
          autocapitalize="none"
          autocorrect="off"
          spellcheck="false"
          aria-invalid={invalid('delete-reference')}
          aria-describedby={describedBy('delete-reference')}
        />
      </div>
      <div class="checkbox">
        <input
          id="delete-confirmed"
          name="confirmed"
          type="checkbox"
          required
          aria-invalid={invalid('delete-confirmed')}
          aria-describedby={describedBy('delete-confirmed')}
        />
        <label for="delete-confirmed">I verified this request</label>
      </div>
      <button type="submit">Delete administrator data</button>
    </fieldset>
  </form>
</section>

<section aria-labelledby="audit-heading">
  <h2 id="audit-heading">Recent retention audit</h2>
  {#if data.audit.length === 0}
    <p>No retention audit events yet.</p>
  {:else}
    <ul>
      {#each data.audit as entry (entry.id)}
        <li>
          <code>{entry.action}</code>
          <time datetime={entry.createdAt}>{entry.createdAt}</time>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  section {
    margin-block: 2rem;
    max-width: 48rem;
  }

  form {
    display: grid;
    gap: 1rem;
    max-width: 40rem;
  }

  fieldset {
    border: 1px solid;
    display: grid;
    gap: 1rem;
    min-width: 0;
    padding: 1rem;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .checkbox {
    align-items: center;
    display: flex;
    gap: 0.5rem;
  }

  label {
    font-weight: 600;
  }

  input,
  button {
    box-sizing: border-box;
    font: inherit;
    font-size: max(1rem, 1em);
    min-height: 44px;
    padding: 0.5rem;
  }

  input[type='checkbox'] {
    height: 24px;
    min-height: 24px;
    min-width: 24px;
    width: 24px;
  }

  button {
    cursor: pointer;
    justify-self: start;
    min-width: 44px;
    padding-inline: 1rem;
  }

  input:focus-visible,
  button:focus-visible {
    outline: 3px solid currentColor;
    outline-offset: 2px;
  }

  #retention-error,
  .status {
    border: 1px solid currentColor;
    max-width: 40rem;
    padding: 0.5rem;
  }

  #retention-error:focus-visible,
  .status:focus-visible {
    outline: 3px solid currentColor;
    outline-offset: 2px;
  }

  pre {
    background: color-mix(in srgb, currentColor 8%, transparent);
    max-width: 100%;
    overflow-wrap: anywhere;
    padding: 1rem;
    white-space: pre-wrap;
  }

  dl {
    display: grid;
    gap: 0.5rem;
    grid-template-columns: minmax(0, 1fr) auto;
  }

  dt,
  dd {
    margin: 0;
  }

  dd {
    font-variant-numeric: tabular-nums;
  }
</style>
