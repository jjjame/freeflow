<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { formatDuration, type CatalogRoutineDetail } from '$lib/catalog';
  import {
    canonicalPreferences,
    localDateKey,
    pruneRecommendationHistory,
    sanitizePreferences,
    selectDailyCandidate,
    type DailyResult,
    type KnownFacetValues,
  } from '$lib/daily';
  import { DURATION_RANGES } from '$lib/duration-ranges';
  import { getLocalStore, type VisitorPreferences } from '$lib/local-data';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  const fields = ['body', 'discipline', 'level', 'equipment', 'duration', 'channel'] as const;

  let ready = $state(false);
  let preferences = $state<VisitorPreferences>({
    body: [],
    discipline: [],
    level: [],
    equipment: [],
    duration: [],
    channel: [],
  });
  let routine = $state<CatalogRoutineDetail | null>(null);
  let noMatch = $state(false);
  let statusMessage = $state('');
  let errorMessage = $state('');
  let lastRequest = $state<{ values: VisitorPreferences; alternative: boolean } | null>(null);
  let requestId = 0;

  function knownValues(): KnownFacetValues {
    return {
      body: data.bodyFocusTags.map((tag) => tag.slug),
      discipline: data.disciplineTags.map((tag) => tag.slug),
      level: data.experienceLevelTags.map((tag) => tag.slug),
      equipment: data.equipmentTags.map((tag) => tag.slug),
      duration: DURATION_RANGES.map((range) => range.id),
      channel: data.channelOptions.map((option) => option.id),
    };
  }

  function appendPreferences(params: URLSearchParams, values: VisitorPreferences): void {
    for (const field of fields) {
      for (const value of values[field]) {
        params.append(field, value);
      }
    }
  }

  async function focusRoutine(): Promise<void> {
    await tick();
    document.getElementById('daily-routine-heading')?.focus();
  }

  function focusPreferences(): void {
    document.getElementById('daily-preferences-heading')?.focus();
  }

  async function requestRoutine(
    values: VisitorPreferences,
    alternative: boolean,
    fromRetry = false,
  ): Promise<void> {
    const id = (requestId += 1);
    const date = localDateKey();
    const canonical = canonicalPreferences(values);
    const params = new URLSearchParams();
    params.set('date', date);
    appendPreferences(params, canonical);
    errorMessage = '';
    statusMessage = '';
    lastRequest = { values: canonical, alternative };
    try {
      const response = await fetch(`/api/daily?${params.toString()}`, {
        headers: { accept: 'application/json' },
      });
      if (id !== requestId) {
        return;
      }
      if (!response.ok) {
        errorMessage = 'The daily routine could not be loaded. Try again.';
        return;
      }
      const result = (await response.json()) as DailyResult;
      if (id !== requestId) {
        return;
      }
      const store = getLocalStore();
      const outcome = selectDailyCandidate({
        candidates: result.candidates,
        selection: store.readDailySelection(),
        history: store.readRecommendationHistory(),
        date: result.date,
        preferencesKey: result.preferencesKey,
        alternative,
      });
      store.saveRecommendationHistory(
        pruneRecommendationHistory(
          store.readRecommendationHistory(),
          result.candidates.map((candidate) => candidate.id),
        ),
      );
      if (outcome.status === 'no_match') {
        routine = null;
        noMatch = true;
        store.clearDailySelection();
        statusMessage =
          result.status === 'pool_empty'
            ? 'No daily routine is available right now.'
            : 'No routine matches these preferences. Adjust your choices and save again.';
        if (fromRetry) {
          focusPreferences();
        }
        return;
      }
      routine = outcome.routine;
      noMatch = false;
      if (outcome.status === 'no_different_match') {
        statusMessage = 'No different routine is available today.';
        if (fromRetry) {
          await focusRoutine();
        }
        return;
      }
      statusMessage = alternative ? 'Showing another daily routine.' : 'Daily routine selected.';
      store.saveDailySelection({
        date: result.date,
        preferencesKey: result.preferencesKey,
        routineId: outcome.routine.id,
      });
      store.recordRecommendation(outcome.routine.id);
      if (fromRetry) {
        await focusRoutine();
      }
    } catch {
      if (id === requestId) {
        errorMessage = 'The daily routine could not be loaded. Try again.';
      }
    }
  }

  function savePreferences(event: SubmitEvent): void {
    event.preventDefault();
    const sanitized = sanitizePreferences(canonicalPreferences(preferences), knownValues());
    preferences = sanitized;
    const store = getLocalStore();
    store.savePreferences(sanitized);
    void requestRoutine(sanitized, false);
  }

  function showAnotherRoutine(): void {
    const store = getLocalStore();
    const saved = sanitizePreferences(store.readPreferences(), knownValues());
    preferences = saved;
    void requestRoutine(saved, true);
  }

  function retry(): void {
    if (lastRequest) {
      void requestRoutine(lastRequest.values, lastRequest.alternative, true);
    }
  }

  onMount(() => {
    const store = getLocalStore();
    const stored = sanitizePreferences(store.readPreferences(), knownValues());
    preferences = stored;
    ready = true;
    void requestRoutine(stored, false);
  });
</script>

<svelte:head>
  <title>Daily routine | Freeflow</title>
</svelte:head>

<h1>Daily routine</h1>

<p>Choose up to six preferences for one stable routine each local day.</p>

{#if errorMessage}
  <p id="daily-error" role="alert">{errorMessage}</p>
{/if}

{#if errorMessage && lastRequest}
  <div class="actions">
    <button type="button" onclick={retry}>Try again</button>
  </div>
{/if}

<p id="daily-status" role="status">{statusMessage}</p>

{#if routine}
  <article aria-labelledby="daily-routine-heading">
    <h2 id="daily-routine-heading" tabindex="-1">Your daily routine</h2>
    <a href={`/routines/${routine.id}`}>{routine.title}</a>
    <p>{routine.channel}</p>
    <p>{formatDuration(routine.durationSeconds)}</p>
    <ul>
      {#each routine.tags as tag (tag.id)}
        <li>{tag.name}</li>
      {/each}
    </ul>
  </article>
  <div class="actions">
    <button type="button" onclick={showAnotherRoutine}>Show another routine</button>
  </div>
{/if}

{#if noMatch}
  <div class="actions">
    <button type="button" onclick={focusPreferences}>Adjust preferences</button>
  </div>
{/if}

{#if ready}
  <form
    action="/daily"
    method="get"
    onsubmit={savePreferences}
    aria-labelledby="daily-preferences-heading"
    aria-describedby={errorMessage ? 'daily-error' : undefined}
  >
    <h2 id="daily-preferences-heading" tabindex="-1">Daily preferences</h2>

    <fieldset>
      <legend>Body focus</legend>
      <ul role="list">
        {#each data.bodyFocusTags as tag (tag.id)}
          <li role="listitem">
            <input
              id={`daily-body-${tag.id}`}
              type="checkbox"
              name="body"
              value={tag.slug}
              bind:group={preferences.body}
            />
            <label for={`daily-body-${tag.id}`}>{tag.name}</label>
          </li>
        {/each}
      </ul>
    </fieldset>

    <fieldset>
      <legend>Duration</legend>
      <ul role="list">
        {#each DURATION_RANGES as range (range.id)}
          <li role="listitem">
            <input
              id={`daily-duration-${range.id}`}
              type="checkbox"
              name="duration"
              value={range.id}
              bind:group={preferences.duration}
            />
            <label for={`daily-duration-${range.id}`}>{range.label}</label>
          </li>
        {/each}
      </ul>
    </fieldset>

    <fieldset>
      <legend>Discipline</legend>
      <ul role="list">
        {#each data.disciplineTags as tag (tag.id)}
          <li role="listitem">
            <input
              id={`daily-discipline-${tag.id}`}
              type="checkbox"
              name="discipline"
              value={tag.slug}
              bind:group={preferences.discipline}
            />
            <label for={`daily-discipline-${tag.id}`}>{tag.name}</label>
          </li>
        {/each}
      </ul>
    </fieldset>

    <fieldset>
      <legend>Experience level</legend>
      <ul role="list">
        {#each data.experienceLevelTags as tag (tag.id)}
          <li role="listitem">
            <input
              id={`daily-level-${tag.id}`}
              type="checkbox"
              name="level"
              value={tag.slug}
              bind:group={preferences.level}
            />
            <label for={`daily-level-${tag.id}`}>{tag.name}</label>
          </li>
        {/each}
      </ul>
    </fieldset>

    <fieldset>
      <legend>Equipment</legend>
      <ul role="list">
        {#each data.equipmentTags as tag (tag.id)}
          <li role="listitem">
            <input
              id={`daily-equipment-${tag.id}`}
              type="checkbox"
              name="equipment"
              value={tag.slug}
              bind:group={preferences.equipment}
            />
            <label for={`daily-equipment-${tag.id}`}>{tag.name}</label>
          </li>
        {/each}
      </ul>
    </fieldset>

    <fieldset>
      <legend>Channel</legend>
      <ul role="list">
        {#each data.channelOptions as option (option.id)}
          <li role="listitem">
            <input
              id={`daily-channel-${option.id}`}
              type="checkbox"
              name="channel"
              value={option.id}
              bind:group={preferences.channel}
            />
            <label for={`daily-channel-${option.id}`}>{option.displayName}</label>
          </li>
        {/each}
      </ul>
    </fieldset>

    <div class="actions">
      <button type="submit">Save preferences</button>
    </div>
  </form>
{/if}

<style>
  form {
    display: grid;
    gap: 1.5rem;
    margin-block-start: 1.5rem;
  }

  fieldset {
    border: 0;
    margin: 0;
    min-inline-size: 0;
    padding: 0;
  }

  legend {
    font-weight: 600;
    margin-block-end: 0.25rem;
  }

  fieldset ul {
    gap: 0;
    list-style: none;
    padding-inline-start: 0;
  }

  li {
    align-items: center;
    display: flex;
    gap: 0.5rem;
  }

  input {
    block-size: 1.5rem;
    flex: none;
    inline-size: 1.5rem;
    margin: 0;
  }

  label {
    align-items: center;
    display: inline-flex;
    min-block-size: 44px;
  }

  button {
    box-sizing: border-box;
    cursor: pointer;
    font: inherit;
    font-size: max(1rem, 1em);
    min-block-size: 44px;
    min-inline-size: 44px;
    padding: 0.5rem 1rem;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  article {
    margin-block-start: 1.5rem;
    overflow-wrap: anywhere;
  }

  article p {
    margin-block: 0.25rem;
  }

  input:focus-visible,
  button:focus-visible {
    outline: 3px solid currentColor;
    outline-offset: 2px;
  }

  #daily-error {
    border: 1px solid currentColor;
    max-width: 40rem;
    padding: 0.5rem;
  }
</style>
