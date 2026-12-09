<script lang="ts">
  import { onMount } from 'svelte';
  import { formatDuration } from '$lib/catalog';
  import { getLocalStore } from '$lib/local-data';
  import { buildEmbedUrl, buildWatchUrl, describePlayerError, parsePlayerEvent } from '$lib/player';
  import { buildRoutineShareUrl, groupRoutineTags } from '$lib/routine-detail';
  import type { PageData } from './$types';

  type PlayerState = 'idle' | 'loading' | 'ready' | 'playing' | 'error';

  let { data }: { data: PageData } = $props();

  let playerState = $state<PlayerState>('idle');
  let playerAttempt = $state(0);
  let playerFrame = $state<HTMLIFrameElement | undefined>(undefined);
  let playerErrorMessage = $state('');
  let shareMessage = $state('');
  let fallbackShareUrl = $state('');
  let favourite = $state(false);
  let favouriteMessage = $state('');
  let online = $state(true);
  let playbackMessage = $state('');

  const available = $derived(data.routine.sourceStatus === 'available');
  const tagGroups = $derived(groupRoutineTags(data.routine.tags));
  const watchUrl = $derived(buildWatchUrl(data.routine.youtubeVideoId));
  const embedUrl = $derived(buildEmbedUrl(data.routine.youtubeVideoId, data.origin));

  function play() {
    playerAttempt += 1;
    playerState = 'loading';
  }

  function retryPlayback() {
    if (!navigator.onLine) {
      playbackMessage = 'You are still offline. Reconnect before retrying playback.';
      return;
    }
    playbackMessage = '';
    play();
  }

  function handlePlayerLoad() {
    playerFrame?.contentWindow?.postMessage(
      JSON.stringify({ event: 'listening' }),
      'https://www.youtube-nocookie.com',
    );
  }

  function handlePlayerMessage(event: MessageEvent) {
    if (!playerFrame || event.source !== playerFrame.contentWindow) {
      return;
    }
    const playerEvent = parsePlayerEvent(event.origin, event.data);
    if (!playerEvent) {
      return;
    }
    if (playerEvent.type === 'playing') {
      playerState = 'playing';
      return;
    }
    if (playerEvent.type === 'ready') {
      if (playerState === 'loading') {
        playerState = 'ready';
      }
      return;
    }
    if (playerEvent.type === 'error') {
      playerErrorMessage = describePlayerError(playerEvent.code ?? 0).message;
      playerState = 'error';
    }
  }

  async function shareRoutine() {
    const url = buildRoutineShareUrl(window.location.origin, data.routine.id);
    shareMessage = '';
    fallbackShareUrl = '';
    let shared = false;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: data.routine.title, url });
        shared = true;
      } catch {
        shared = false;
      }
    }
    if (shared) {
      shareMessage = 'Routine link shared.';
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      shareMessage = 'Link copied to clipboard.';
    } catch {
      fallbackShareUrl = url;
      shareMessage =
        'Automatic copying did not occur. Select the routine link and copy it manually.';
    }
  }

  function toggleFavourite() {
    const store = getLocalStore();
    if (favourite) {
      store.removeFavourite(data.routine.id);
      favourite = false;
      favouriteMessage = 'Removed from favourites.';
      return;
    }
    store.addFavourite({
      id: data.routine.id,
      title: data.routine.title,
      channel: data.routine.channel,
    });
    favourite = true;
    favouriteMessage = 'Added to favourites.';
  }

  onMount(() => {
    favourite = getLocalStore()
      .readFavourites()
      .some((entry) => entry.id === data.routine.id);
    online = navigator.onLine;
    const updateConnection = () => {
      online = navigator.onLine;
      if (online) {
        playbackMessage = '';
      }
    };
    window.addEventListener('message', handlePlayerMessage);
    window.addEventListener('online', updateConnection);
    window.addEventListener('offline', updateConnection);
    const connectionCheck = setInterval(updateConnection, 1000);
    return () => {
      clearInterval(connectionCheck);
      window.removeEventListener('message', handlePlayerMessage);
      window.removeEventListener('online', updateConnection);
      window.removeEventListener('offline', updateConnection);
    };
  });
</script>

<svelte:head>
  <title>{data.routine.title} | Freeflow</title>
</svelte:head>

<h1>{data.routine.title}</h1>

<dl>
  <dt>Channel</dt>
  <dd>{data.routine.channel}</dd>
  <dt>Duration</dt>
  <dd>{formatDuration(data.routine.durationSeconds)}</dd>
</dl>

{#each tagGroups as group (group.kind)}
  <div class="tag-group">
    <h2>{group.label}</h2>
    <ul>
      {#each group.tags as tag (tag.id)}
        <li>{tag.name}</li>
      {/each}
    </ul>
  </div>
{/each}

<div class="actions">
  <button type="button" aria-pressed={favourite} onclick={toggleFavourite}>
    {favourite ? 'Remove from favourites' : 'Add to favourites'}
  </button>
  <button type="button" onclick={shareRoutine}>Share routine</button>
  <a href={watchUrl}>View original on YouTube</a>
</div>

<p role="status">{favouriteMessage}</p>

{#if fallbackShareUrl}
  <label for="routine-share-url">Routine link</label>
  <input id="routine-share-url" readonly value={fallbackShareUrl} />
{/if}

<p role="status">{shareMessage}</p>

<div class="player">
  {#if available}
    {#if playerState === 'idle'}
      <button type="button" class="play" onclick={play}>Play video</button>
    {:else if playerState === 'error'}
      <div role="alert">
        <p>{playerErrorMessage}</p>
        <button type="button" onclick={retryPlayback}>Retry playback</button>
      </div>
    {:else}
      {#key playerAttempt}
        <iframe
          bind:this={playerFrame}
          src={embedUrl}
          title={`Video player for ${data.routine.title}`}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowfullscreen
          onload={handlePlayerLoad}
        ></iframe>
      {/key}
      {#if playerState === 'loading'}
        <p role="status">Loading player…</p>
      {/if}
      {#if !online}
        <div role="alert">
          <p>The video player lost its internet connection. Playback is not available offline.</p>
          <button type="button" onclick={retryPlayback}>Retry playback</button>
        </div>
      {/if}
    {/if}
    {#if playbackMessage}
      <p role="status">{playbackMessage}</p>
    {/if}
  {:else}
    <p role="status">The source is currently unavailable.</p>
  {/if}
</div>

{#if !available}
  <p><a href="/">Back to catalog</a></p>
{/if}

<style>
  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.25rem 1rem;
  }

  dt {
    font-weight: 600;
  }

  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .tag-group {
    margin-block-start: 1rem;
  }

  .player {
    margin-block: 1.5rem;
  }

  iframe {
    aspect-ratio: 16 / 9;
    border: 0;
    inline-size: 100%;
  }

  button,
  input {
    font: inherit;
    min-block-size: 44px;
    min-inline-size: 44px;
    padding: 0.5rem;
    box-sizing: border-box;
  }

  input {
    inline-size: 100%;
    margin-block-start: 0.25rem;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  button:focus-visible,
  input:focus-visible,
  a:focus-visible {
    outline: 3px solid currentColor;
    outline-offset: 2px;
  }
</style>
