<script lang="ts">
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  const groups = [
    { kind: 'body_focus', legend: 'Body focus defaults' },
    { kind: 'discipline', legend: 'Discipline defaults' },
    { kind: 'experience_level', legend: 'Experience level defaults' },
    { kind: 'equipment', legend: 'Equipment defaults' },
  ] as const;

  function tagsFor(kind: (typeof groups)[number]['kind']) {
    return data.tags.filter((tag) => tag.kind === kind);
  }

  function invalid(fieldId: string): 'true' | undefined {
    return form?.fieldId === fieldId ? 'true' : undefined;
  }

  function describedBy(fieldId: string): string | undefined {
    return form?.fieldId === fieldId ? 'channels-error' : undefined;
  }

  let channelInputValue = $derived(form && 'channelInput' in form ? form.channelInput : '');
  let manualChannelIdValue = $derived(
    form && 'manualChannelId' in form ? form.manualChannelId : '',
  );
  let displayNameValue = $derived(form && 'displayName' in form ? form.displayName : '');

  function defaultChecked(kind: (typeof groups)[number]['kind'], tagId: string): boolean {
    if (!form || !('defaults' in form) || !form.defaults) {
      return false;
    }
    return form.defaults.some((item) => item.kind === kind && item.tagId === tagId);
  }

  function manualIsOpen(): boolean {
    if (!form) {
      return false;
    }
    if ('manualChannelId' in form && form.manualChannelId !== '') {
      return true;
    }
    return 'fieldId' in form && form.fieldId === 'register-manual-channel-id';
  }

  $effect(() => {
    if (!form?.message) {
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

{#if form?.message}
  <p id="channels-error" role="alert" tabindex="-1">{form.message}</p>
{/if}

{#if data.notice}
  <p id="channels-notice" role="status" tabindex="-1">{data.notice}</p>
{/if}

<form method="post" action="?/register" aria-labelledby="allowlist-channel-heading">
  <h2 id="allowlist-channel-heading">Allowlist channel</h2>
  <div class="field">
    <label for="register-channel-input">YouTube channel URL</label>
    <input
      id="register-channel-input"
      name="channelInput"
      type="text"
      value={channelInputValue}
      aria-invalid={invalid('register-channel-input')}
      aria-describedby={describedBy('register-channel-input')}
    />
  </div>
  <details open={manualIsOpen()}>
    <summary>Register with a channel ID</summary>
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
  </details>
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
            id={`register-${group.kind}-${tag.id}`}
            name={group.kind}
            type="checkbox"
            value={tag.id}
            checked={defaultChecked(group.kind, tag.id)}
          />
          <label for={`register-${group.kind}-${tag.id}`}>{tag.name}</label>
        </div>
      {/each}
    </fieldset>
  {/each}
  <button type="submit">Allowlist channel</button>
</form>

<ul>
  {#each data.channels as channel (channel.id)}
    <li>
      <h2>{channel.displayName}</h2>
      <p class="channel-id">YouTube channel ID: {channel.youtubeChannelId}</p>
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
