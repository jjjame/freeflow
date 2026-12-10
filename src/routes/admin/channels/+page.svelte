<script lang="ts">
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let message = $derived(form && 'message' in form ? form.message : null);
  let fieldId = $derived(form && 'fieldId' in form ? form.fieldId : null);
  let channelInputValue = $derived(form && 'channelInput' in form ? form.channelInput : '');
  let manualChannelIdValue = $derived(
    form && 'manualChannelId' in form ? form.manualChannelId : '',
  );
  let displayNameValue = $derived(form && 'displayName' in form ? form.displayName : '');
  let enabledValue = $derived(form && 'enabled' in form ? form.enabled : true);
  let resolvedChannelId = $derived(
    form && 'youtubeChannelId' in form && form.youtubeChannelId ? form.youtubeChannelId : null,
  );
  let resolvedHandle = $derived(
    form && 'youtubeHandle' in form && form.youtubeHandle ? form.youtubeHandle : null,
  );
  let resolvedMethod = $derived(
    form && 'method' in form && form.method === 'lookup-selected'
      ? 'lookup-selected'
      : 'lookup-single',
  );
  let candidates = $derived(form && 'candidates' in form && form.candidates ? form.candidates : []);
  let manualLookupOutcome = $derived(
    form && 'lookupOutcome' in form && form.lookupOutcome && !resolvedChannelId
      ? form.lookupOutcome
      : 'no_key',
  );
  let deleteConfirmation = $derived(
    form && 'deleteConfirmation' in form ? form.deleteConfirmation : null,
  );

  function invalid(inputId: string): 'true' | undefined {
    return fieldId === inputId ? 'true' : undefined;
  }

  function describedBy(inputId: string): string | undefined {
    const ids = inputId === 'register-channel-input' ? ['channel-input-help'] : [];
    if (fieldId === inputId) {
      ids.push('channels-error');
    }
    return ids.length > 0 ? ids.join(' ') : undefined;
  }

  function manualIsOpen(): boolean {
    if (!form) {
      return false;
    }
    if ('manualChannelId' in form && form.manualChannelId !== '') {
      return true;
    }
    return (
      'fieldId' in form &&
      (form.fieldId === 'register-manual-channel-id' ||
        form.fieldId === 'register-manual-display-name')
    );
  }

  $effect(() => {
    if (!message) {
      return;
    }
    document.getElementById('channels-error')?.focus();
  });

  $effect(() => {
    if (!data.notice) {
      return;
    }
    document.getElementById('channels-notice')?.focus();
  });
</script>

<svelte:head>
  <title>Channel allowlist | Freeflow</title>
</svelte:head>

<h1>Channel allowlist</h1>

{#if message}
  <p id="channels-error" role="alert" tabindex="-1">{message}</p>
{/if}

{#if data.notice}
  <p id="channels-notice" role="status" tabindex="-1">{data.notice}</p>
{/if}

{#if deleteConfirmation}
  <section aria-labelledby="delete-confirmation-heading">
    <form method="post" action="?/delete" aria-labelledby="delete-confirmation-heading">
      <h2 id="delete-confirmation-heading">Delete {deleteConfirmation.displayName}?</h2>
      <p>
        Deleting {deleteConfirmation.displayName} permanently removes the channel and all of its routines,
        including published routines, routine tags, tag proposals, audit events and import history. This
        hard deletion is irreversible and cannot be undone.
      </p>
      <input type="hidden" name="channelId" value={deleteConfirmation.channelId} />
      <button type="submit">Delete channel permanently</button>
    </form>
    <a class="cancel" href="/admin/channels">Cancel</a>
  </section>
{:else}
  <form method="post" action="?/resolve" aria-label="Resolve channel">
    <div class="field">
      <label for="register-channel-input">YouTube channel URL or handle</label>
      <input
        id="register-channel-input"
        name="channelInput"
        type="text"
        value={channelInputValue}
        aria-invalid={invalid('register-channel-input')}
        aria-describedby={describedBy('register-channel-input')}
      />
      <p id="channel-input-help" class="help">
        Accepted forms: a full channel URL (youtube.com/channel/UC...), an @handle, a bare handle,
        youtube.com/user/&lt;name&gt;, youtube.com/c/&lt;name&gt; or youtube.com/&lt;name&gt;.
      </p>
    </div>
    <button type="submit">Resolve channel</button>
  </form>

  {#if resolvedChannelId}
    <form method="post" action="?/register" aria-label="Register channel">
      <input name="youtubeHandle" type="hidden" value={resolvedHandle ?? ''} />
      <input name="method" type="hidden" value={resolvedMethod} />
      <input name="lookupOutcome" type="hidden" value="resolved" />
      <div class="field">
        <label for="register-display-name">Display name</label>
        <input
          id="register-display-name"
          name="displayName"
          type="text"
          required
          value={displayNameValue}
          aria-invalid={invalid('register-display-name')}
          aria-describedby={describedBy('register-display-name')}
        />
      </div>
      <div class="field">
        <label for="register-youtube-channel-id">YouTube channel ID</label>
        <input
          id="register-youtube-channel-id"
          name="youtubeChannelId"
          type="text"
          value={resolvedChannelId}
          readonly
        />
      </div>
      <p class="identity">YouTube channel ID: {resolvedChannelId}</p>
      {#if resolvedHandle}
        <p class="identity">YouTube handle: @{resolvedHandle}</p>
      {/if}
      <div class="checkbox">
        <input
          id="resolved-enabled"
          name="enabled"
          type="checkbox"
          value="true"
          checked={enabledValue}
        />
        <label for="resolved-enabled">Enabled</label>
      </div>
      <button type="submit">Register channel</button>
    </form>
  {:else if candidates.length > 0}
    <form method="post" action="?/choose" aria-label="Choose channel">
      <fieldset>
        <legend>Channels that matched</legend>
        {#each candidates as candidate}
          <input type="hidden" name="candidateChannelId" value={candidate.channelId} />
          <input type="hidden" name="candidateDisplayName" value={candidate.displayName} />
          <div class="candidate">
            <input
              id={`candidate-${candidate.channelId}`}
              name="candidateId"
              type="radio"
              value={candidate.channelId}
            />
            <label for={`candidate-${candidate.channelId}`}>{candidate.displayName}</label>
            <p class="identity">YouTube channel ID: {candidate.channelId}</p>
          </div>
        {/each}
      </fieldset>
      <button type="submit">Use selected channel</button>
    </form>
  {/if}

  <details open={manualIsOpen()}>
    <summary>Register with a channel ID</summary>
    <form method="post" action="?/register" aria-label="Register with a channel ID">
      <input name="method" type="hidden" value="manual" />
      <input name="lookupOutcome" type="hidden" value={manualLookupOutcome} />
      <div class="field">
        <label for="register-manual-channel-id">YouTube channel ID</label>
        <input
          id="register-manual-channel-id"
          name="manualChannelId"
          type="text"
          value={manualChannelIdValue}
          aria-invalid={invalid('register-manual-channel-id')}
          aria-describedby={describedBy('register-manual-channel-id')}
        />
      </div>
      <div class="field">
        <label for="register-manual-display-name">Display name</label>
        <input
          id="register-manual-display-name"
          name="displayName"
          type="text"
          required
          value={displayNameValue}
          aria-invalid={invalid('register-manual-display-name')}
          aria-describedby={describedBy('register-manual-display-name')}
        />
      </div>
      <div class="checkbox">
        <input
          id="manual-enabled"
          name="enabled"
          type="checkbox"
          value="true"
          checked={enabledValue}
        />
        <label for="manual-enabled">Enabled</label>
      </div>
      <button type="submit">Register channel</button>
    </form>
  </details>

  <ul>
    {#each data.channels as channel (channel.id)}
      <li>
        <h2>{channel.displayName}</h2>
        <p class="channel-id">YouTube channel ID: {channel.youtubeChannelId}</p>
        {#if channel.youtubeHandle}
          <p class="channel-id">YouTube handle: @{channel.youtubeHandle}</p>
        {/if}
        <p>Status: {channel.enabled ? 'Enabled' : 'Disabled'}</p>
        {#if channel.lastAuditAction}
          <p class="audit">
            Last audited: {channel.lastAuditAction} at
            <time datetime={channel.lastAuditAt}>{channel.lastAuditAt}</time>
          </p>
        {/if}
        <form
          method="post"
          action="?/update"
          aria-label={`Edit channel ${channel.displayName} (${channel.youtubeChannelId})`}
        >
          <input type="hidden" name="channelId" value={channel.id} />
          <input type="hidden" name="updatedAt" value={channel.updatedAt} />
          <div class="field">
            <label for={`update-display-name-${channel.id}`}>Display name</label>
            <input
              id={`update-display-name-${channel.id}`}
              name="displayName"
              type="text"
              required
              value={channel.displayName}
            />
          </div>
          <p class="channel-id">YouTube channel ID: {channel.youtubeChannelId}</p>
          {#if channel.youtubeHandle}
            <p class="channel-id">YouTube handle: @{channel.youtubeHandle}</p>
          {/if}
          <button type="submit">Save changes</button>
        </form>
        <form
          method="post"
          action="?/setEnabled"
          aria-label={`Channel status for ${channel.displayName} (${channel.youtubeChannelId})`}
        >
          <input type="hidden" name="channelId" value={channel.id} />
          <input type="hidden" name="enabled" value={channel.enabled ? 'false' : 'true'} />
          <input type="hidden" name="updatedAt" value={channel.updatedAt} />
          <button type="submit">{channel.enabled ? 'Disable channel' : 'Enable channel'}</button>
        </form>
        <form
          method="post"
          action="?/delete"
          aria-label={`Delete channel ${channel.displayName} (${channel.youtubeChannelId})`}
        >
          <input type="hidden" name="channelId" value={channel.id} />
          <button type="submit" formaction="?/requestDelete">Delete channel</button>
        </form>
      </li>
    {/each}
  </ul>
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
    min-inline-size: 0;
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
    justify-content: flex-start;
    min-inline-size: 0;
  }

  .candidate {
    display: grid;
    gap: 0.5rem;
    grid-template-columns: auto 1fr;
  }

  .candidate .identity {
    grid-column: 2;
  }

  label {
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  input,
  button {
    box-sizing: border-box;
    font: inherit;
    font-size: max(1rem, 1em);
    min-height: 44px;
    padding: 0.5rem;
  }

  button {
    cursor: pointer;
    justify-self: start;
    min-width: 44px;
    padding-inline: 1rem;
  }

  .cancel {
    align-items: center;
    display: inline-flex;
    min-height: 44px;
    padding-inline: 1rem;
  }

  input:focus-visible,
  input[type='radio']:focus,
  button:focus-visible,
  .cancel:focus-visible {
    outline: 3px solid currentColor;
    outline-offset: 2px;
  }

  #channels-error {
    border: 1px solid currentColor;
    max-width: 40rem;
    padding: 0.5rem;
  }

  #channels-notice {
    border: 1px solid currentColor;
    max-width: 40rem;
    padding: 0.5rem;
  }

  #channels-notice:focus-visible {
    outline: 3px solid currentColor;
    outline-offset: 2px;
  }
</style>
