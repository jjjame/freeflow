<script lang="ts">
  import { formatDuration } from '$lib/catalog';
  import type { PublicationIssue } from '$lib/review';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  const titleField = 'editorial-title';
  const tagGroups = [
    { kind: 'body_focus', legend: 'Body focus' },
    { kind: 'discipline', legend: 'Discipline' },
    { kind: 'experience_level', legend: 'Experience level' },
    { kind: 'equipment', legend: 'Equipment' },
  ] as const;

  function tagsFor(kind: (typeof tagGroups)[number]['kind']) {
    return data.tags.filter((tag) => tag.kind === kind);
  }

  function isSelected(tagId: string): boolean {
    return data.routine.tags.some((tag) => tag.id === tagId);
  }

  const pendingProposals = $derived(
    data.proposals.filter((proposal) => proposal.status === 'pending'),
  );

  function invalid(fieldId: string): 'true' | undefined {
    return form?.fieldId === fieldId ? 'true' : undefined;
  }

  function describedBy(fieldId: string): string | undefined {
    return form?.fieldId === fieldId ? 'routines-error' : undefined;
  }

  function issueLabel(issue: PublicationIssue): string {
    switch (issue) {
      case 'missing_source_identity':
        return 'Add a YouTube video identity for the source.';
      case 'missing_title':
        return 'Enter an editorial title.';
      case 'missing_channel':
        return 'Link the routine to a channel with a display name and YouTube channel identity.';
      case 'non_positive_duration':
        return 'The source duration must be greater than zero.';
    }
  }

  $effect(() => {
    if (!form?.message) {
      return;
    }
    document.getElementById(form.fieldId ?? 'routines-error')?.focus();
  });
</script>

<svelte:head>
  <title>Review routine | Freeflow</title>
</svelte:head>

<h1>Review routine</h1>

<p><a href="/admin/routines">Back to routines</a></p>

{#if form?.message}
  <p id="routines-error" role="alert" tabindex="-1">{form.message}</p>
{/if}

<section aria-labelledby="source-preview-heading">
  <h2 id="source-preview-heading">Official source preview</h2>
  <dl>
    <dt>Editorial title</dt>
    <dd>{data.routine.title || 'Not set'}</dd>
    <dt>Source title</dt>
    <dd>{data.routine.sourceTitle}</dd>
    <dt>Source description</dt>
    <dd>{data.routine.sourceDescription}</dd>
    <dt>Channel</dt>
    <dd>{data.routine.channelName}</dd>
    <dt>YouTube channel ID</dt>
    <dd>{data.routine.channelYoutubeId || 'Not available'}</dd>
    <dt>YouTube video ID</dt>
    <dd>{data.routine.youtubeVideoId || 'Not available'}</dd>
    <dt>Duration</dt>
    <dd>{formatDuration(data.routine.durationSeconds)} ({data.routine.durationSeconds} seconds)</dd>
    <dt>Classification</dt>
    <dd>{data.routine.classification}</dd>
    <dt>Source availability</dt>
    <dd>{data.routine.sourceStatus}</dd>
  </dl>
  {#if data.routine.youtubeVideoId.trim()}
    <p>
      <a href={`https://www.youtube.com/watch?v=${data.routine.youtubeVideoId}`}>
        Open official YouTube source
      </a>
    </p>
  {/if}
  <p>Status: {data.routine.status}</p>
  <p>Version {data.routine.version}</p>
  {#if data.routine.lastAuditAction}
    <p>
      Last audit: {data.routine.lastAuditAction} at
      <time datetime={data.routine.lastAuditAt ?? undefined}>{data.routine.lastAuditAt}</time>
    </p>
  {:else}
    <p>Last audit: none</p>
  {/if}
</section>

<section aria-labelledby="general-pool-heading">
  <h2 id="general-pool-heading">General pool</h2>
  <p>General pool: {data.routine.generalDaily ? 'Yes' : 'No'}</p>
</section>

<form method="post" action="?/generalPool" aria-labelledby="general-pool-form-heading">
  <h2 id="general-pool-form-heading">General pool membership</h2>
  <input type="hidden" name="version" value={data.routine.version} />
  <div class="checkbox">
    <input
      id="general-daily"
      name="generalDaily"
      type="checkbox"
      value="true"
      checked={data.routine.generalDaily}
    />
    <label for="general-daily">Include in general pool</label>
  </div>
  <div class="actions">
    <button type="submit">Save general pool</button>
  </div>
</form>

<section aria-labelledby="publication-requirements-heading">
  <h2 id="publication-requirements-heading">Publication requirements</h2>
  {#if data.routine.publicationIssues.length === 0}
    <p>All publication requirements are met.</p>
  {:else}
    <ul>
      {#each data.routine.publicationIssues as issue (issue)}
        <li>{issueLabel(issue)}</li>
      {/each}
    </ul>
  {/if}
</section>

<form method="post" action="?/save" aria-labelledby="review-form-heading">
  <h2 id="review-form-heading">Editorial review</h2>
  <input type="hidden" name="version" value={data.routine.version} />
  <div class="field">
    <label for={titleField}>Editorial title</label>
    <input
      id={titleField}
      name="title"
      type="text"
      value={data.routine.title}
      required
      aria-invalid={invalid(titleField)}
      aria-describedby={describedBy(titleField)}
    />
  </div>
  {#each tagGroups as group (group.kind)}
    <fieldset>
      <legend>{group.legend}</legend>
      {#each tagsFor(group.kind) as tag (tag.id)}
        <div class="checkbox">
          <input
            id={`${group.kind}-${tag.id}`}
            name={group.kind}
            type="checkbox"
            value={tag.id}
            checked={isSelected(tag.id)}
          />
          <label for={`${group.kind}-${tag.id}`}>{tag.name}</label>
        </div>
      {/each}
    </fieldset>
  {/each}
  <div class="actions">
    <button type="submit">Save changes</button>
    <button type="submit" formaction="?/publish">Publish</button>
  </div>
</form>

<section aria-labelledby="tag-proposals-heading">
  <h2 id="tag-proposals-heading">Tag proposals</h2>
  <form method="post" action="?/apply" aria-labelledby="tag-proposals-heading">
    <input type="hidden" name="version" value={data.routine.version} />
    <div class="actions">
      <button type="submit" formaction="?/suggest">Suggest tags</button>
    </div>
    {#if pendingProposals.length === 0}
      <p>No pending tag proposals.</p>
    {:else}
      <fieldset>
        <legend>Pending tag proposals</legend>
        {#each pendingProposals as proposal (proposal.id)}
          <div class="checkbox">
            <input
              id={`proposal-${proposal.id}`}
              name="proposalId"
              type="checkbox"
              value={proposal.id}
            />
            <label for={`proposal-${proposal.id}`}>{proposal.name}</label>
          </div>
        {/each}
      </fieldset>
      <div class="actions">
        <button type="submit">Apply selected</button>
        <button type="submit" formaction="?/discard">Discard selected</button>
      </div>
    {/if}
  </form>
</section>

<form method="post" action="?/unpublish" aria-labelledby="unpublish-heading">
  <h2 id="unpublish-heading">Unpublish</h2>
  <input type="hidden" name="version" value={data.routine.version} />
  <button type="submit">Unpublish</button>
</form>

{#if data.sourceCheckAvailable}
  <form method="post" action="?/sourceCheck" aria-labelledby="source-check-heading">
    <h2 id="source-check-heading">Source check</h2>
    <button type="submit">Run source check</button>
  </form>
{/if}

<style>
  form {
    display: grid;
    gap: 1rem;
    max-width: 40rem;
  }

  fieldset {
    border: 1px solid;
    display: grid;
    gap: 1rem;
    padding: 1rem;
  }

  dl {
    display: grid;
    gap: 0.5rem;
  }

  dt {
    font-weight: 600;
  }

  dd {
    margin: 0 0 0.5rem;
    overflow-wrap: anywhere;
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
    justify-content: flex-start;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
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
    block-size: 1.5rem;
    inline-size: 1.5rem;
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

  #routines-error {
    border: 1px solid currentColor;
    max-width: 40rem;
    padding: 0.5rem;
  }
</style>
