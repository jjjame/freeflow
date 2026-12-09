export interface PlayerReadyEvent {
  type: 'ready';
}

export interface PlayerPlayingEvent {
  type: 'playing';
}

export interface PlayerErrorEvent {
  type: 'error';
  code: number | null;
}

export type PlayerEvent = PlayerReadyEvent | PlayerPlayingEvent | PlayerErrorEvent;

export interface PlayerErrorDescription {
  kind: 'embedding-blocked' | 'could-not-start';
  message: string;
}

export function describePlayerError(code: number): PlayerErrorDescription {
  if (code === 101 || code === 150) {
    return {
      kind: 'embedding-blocked',
      message: 'Embedding is blocked for this video. Watch it on YouTube through the source link.',
    };
  }
  return {
    kind: 'could-not-start',
    message: 'The video player could not start. Retry playback or watch it on YouTube.',
  };
}

const embedOrigin = 'https://www.youtube-nocookie.com';

interface PlayerMessage {
  event?: unknown;
  info?: unknown;
}

function parsePlayerMessage(origin: string, data: unknown): PlayerMessage | null {
  if (origin !== embedOrigin || typeof data !== 'string') {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return null;
  }
  return parsed as PlayerMessage;
}

export function buildWatchUrl(videoId: string): string {
  const url = new URL('https://www.youtube.com/watch');
  url.searchParams.set('v', videoId);
  return url.toString();
}

export function buildEmbedUrl(videoId: string, origin: string): string {
  const url = new URL(`${embedOrigin}/embed/${encodeURIComponent(videoId)}`);
  url.searchParams.set('enablejsapi', '1');
  url.searchParams.set('origin', origin);
  url.searchParams.set('playsinline', '1');
  return url.toString();
}

export function parsePlayerEvent(origin: string, data: unknown): PlayerEvent | null {
  const message = parsePlayerMessage(origin, data);
  if (!message) {
    return null;
  }
  if (message.event === 'onReady') {
    return { type: 'ready' };
  }
  if (message.event === 'onStateChange' && message.info === 1) {
    return { type: 'playing' };
  }
  if (message.event === 'onError' && typeof message.info === 'number') {
    return { type: 'error', code: message.info };
  }
  return null;
}
