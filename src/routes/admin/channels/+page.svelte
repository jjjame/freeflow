<script lang="ts">
  import type { ChannelDefaultInput } from '$lib/channels';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  const groups = [
    { kind: 'body_focus', legend: 'Body focus defaults' },
    { kind: 'discipline', legend: 'Discipline defaults' },
    { kind: 'experience_level', legend: 'Experience level defaults' },
    { kind: 'equipment', legend: 'Equipment defaults' },
  ] as const;

  let message = $derived(form && 'message' in form ? form.message : null);
  let fieldId = $derived(form && 'fieldId' in form ? form.fieldId : null);
  let channelInputValue = $derived(form && 'channelInput' in form ? form.channelInput : '');
  let manualChannelIdValue = $derived(
    form && 'manualChannelId' in form ? form.manualChannelId : '',
  );
  let displayNameValue = $derived(form && 'displayName' in form ? form.displayName : '');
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

  function tagsFor(kind: (typeof groups)[number]['kind']) {
    return data.tags.filter((tag) => tag.kind === kind);
  }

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

  function defaultChecked(kind: (typeof groups)[number]['kind'], tagId: string): boolean {
    if (!form || !('defaults' in form) || !form.defaults) {
      return false;
    }
    return (form.defaults as ChannelDefaultInput[]).some(
      (item) => item.kind === kind && item.tagId === tagId,
    );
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
    {#each groups as group (group.kind)}
      <fieldset>
        <legend>{group.legend}</legend>
        {#each tagsFor(group.kind) as tag (tag.id)}
          <div class="checkbox">
            <input
              id={`resolved-${group.kind}-${tag.id}`}
              name={group.kind}
              type="checkbox"
              value={tag.id}
              checked={defaultChecked(group.kind, tag.id)}
            />
            <label for={`resolved-${group.kind}-${tag.id}`}>{tag.name}</label>
          </div>
        {/each}
      </fieldset>
    {/each}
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
    {#each groups as group (group.kind)}
      <fieldset>
        <legend>{group.legend}</legend>
        {#each tagsFor(group.kind) as tag (tag.id)}
          <div class="checkbox">
            <input
              id={`manual-${group.kind}-${tag.id}`}
              name={group.kind}
              type="checkbox"
              value={tag.id}
              checked={defaultChecked(group.kind, tag.id)}
            />
            <label for={`manual-${group.kind}-${tag.id}`}>{tag.name}</label>
          </div>
        {/each}
      </fieldset>
    {/each}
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
        aria-label={`Defaults for ${channel.displayName} (${channel.youtubeChannelId})`}
      >
        <input type="hidden" name="channelId" value={channel.id} />
        <input type="hidden" name="updatedAt" value={channel.updatedAt} />
        {#each groups as group (group.kind)}
          <fieldset>
            <legend>{group.legend}</legend>
            {#each tagsFor(group.kind) as tag (tag.id)}
              <div class="checkbox">
                <input
                  id={`update-${channel.id}-${group.kind}-${tag.id}`}
                  name={group.kind}
                  type="checkbox"
                  value={tag.id}
                  checked={channel.defaults.some(
                    (item) => item.kind === group.kind && item.tagId === tag.id,
                  )}
                />
                <label for={`update-${channel.id}-${group.kind}-${tag.id}`}>{tag.name}</label>
              </div>
            {/each}
          </fieldset>
        {/each}
        <button type="submit">Save defaults</button>
      </form>
      <form
        method="post"
        action="?/setEnabled"
        aria-label={`Channel status for ${channel.displayName} (${channel.youtubeChannelId})`}
      >
        <input type="hidden" name="channelId" value={channel.id} />
        <input type="hidden" name="enabled" value={channel.enabled ? 'false' : 'true'} />
        <button type="submit">{channel.enabled ? 'Disable channel' : 'Enable channel'}</button>
      </form>
    </li>
  {/each}
</ul>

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

  input:focus-visible,
  input[type='radio']:focus,
  button:focus-visible {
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
