<script lang="ts">
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let bodyFocusTags = $derived(data.tags.filter((tag) => tag.kind === 'body_focus'));

  function parentNameFor(parentId: string | null): string | null {
    return data.tags.find((tag) => tag.id === parentId)?.name ?? null;
  }

  function invalid(fieldId: string): 'true' | undefined {
    return form?.fieldId === fieldId ? 'true' : undefined;
  }

  function describedBy(fieldId: string): string | undefined {
    return form?.fieldId === fieldId ? 'taxonomy-error' : undefined;
  }

  $effect(() => {
    if (!form?.message) {
      return;
    }
    document.getElementById(form.fieldId ?? 'taxonomy-error')?.focus();
  });
</script>

<svelte:head>
  <title>Routine taxonomy | Freeflow</title>
</svelte:head>

<h1>Routine taxonomy</h1>

{#if form?.message}
  <p id="taxonomy-error" role="alert" tabindex="-1">{form.message}</p>
{/if}

<form method="post" action="?/create" aria-labelledby="add-tag-heading">
  <h2 id="add-tag-heading">Add tag</h2>
  <div class="field">
    <label for="add-kind">Kind</label>
    <select
      id="add-kind"
      name="kind"
      required
      aria-invalid={invalid('add-kind')}
      aria-describedby={describedBy('add-kind')}
    >
      <option value="body_focus">Body focus</option>
      <option value="discipline">Discipline</option>
      <option value="experience_level">Experience level</option>
      <option value="equipment">Equipment</option>
    </select>
  </div>
  <div class="field">
    <label for="add-name">Name</label>
    <input
      id="add-name"
      name="name"
      type="text"
      required
      aria-invalid={invalid('add-name')}
      aria-describedby={describedBy('add-name')}
    />
  </div>
  <div class="field">
    <label for="add-parent">Parent tag (body focus only)</label>
    <select
      id="add-parent"
      name="parentId"
      aria-invalid={invalid('add-parent')}
      aria-describedby={describedBy('add-parent')}
    >
      <option value="" label="None">None</option>
      {#each bodyFocusTags as tag (tag.id)}
        <option value={tag.id} label={tag.name}>— {tag.name}</option>
      {/each}
    </select>
  </div>
  <button type="submit">Add tag</button>
</form>

<ul>
  {#each data.tags as tag (tag.id)}
    <li>
      <p class="tag-name">{tag.name}</p>
      <p>Normalized: {tag.normalizedName}</p>
      <p>Slug: {tag.slug}</p>
      <p>Parent: {parentNameFor(tag.parentId) ?? 'None'}</p>
      <form method="post" action="?/delete">
        <input type="hidden" name="tagId" value={tag.id} />
        <button type="submit">Delete {tag.name}</button>
      </form>
      <form method="post" action="?/update">
        <fieldset>
          <legend>Edit {tag.name}</legend>
          <div class="field">
            <label for={`edit-name-${tag.id}`}>Name</label>
            <input
              id={`edit-name-${tag.id}`}
              name="name"
              type="text"
              value={tag.name}
              required
              aria-invalid={invalid(`edit-name-${tag.id}`)}
              aria-describedby={describedBy(`edit-name-${tag.id}`)}
            />
          </div>
          {#if tag.kind === 'body_focus'}
            <div class="field">
              <label for={`edit-parent-${tag.id}`}>Parent tag (body focus only)</label>
              <select
                id={`edit-parent-${tag.id}`}
                name="parentId"
                aria-invalid={invalid(`edit-parent-${tag.id}`)}
                aria-describedby={describedBy(`edit-parent-${tag.id}`)}
              >
                <option value="" label="None">None</option>
                {#each bodyFocusTags as option (option.id)}
                  <option
                    value={option.id}
                    label={option.name}
                    selected={option.id === tag.parentId}
                  >
                    — {option.name}
                  </option>
                {/each}
              </select>
            </div>
          {/if}
          <input type="hidden" name="tagId" value={tag.id} />
          <button type="submit">Save changes</button>
        </fieldset>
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
    padding: 1rem;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  label {
    font-weight: 600;
  }

  input,
  select,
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
  select:focus-visible,
  button:focus-visible {
    outline: 3px solid currentColor;
    outline-offset: 2px;
  }

  #taxonomy-error {
    border: 1px solid currentColor;
    max-width: 40rem;
    padding: 0.5rem;
  }
</style>
