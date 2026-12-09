export interface PlayerReadyEvent {
  type: 'ready';
}

export interface PlayerErrorEvent {
  type: 'error';
  code: number | null;
}

export type PlayerEvent = PlayerReadyEvent | PlayerErrorEvent;

export interface PlayerErrorDescription {
  kind: 'embedding-blocked' | 'could-not-start';
  message: string;
}

export function describePlayerError(code: number): PlayerErrorDescription {
  throw new Error('not implemented');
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

export function buildEmbedUrl(videoId: string): string {
  return `${embedOrigin}/embed/${encodeURIComponent(videoId)}?enablejsapi=1&autoplay=1`;
}

export function parsePlayerEvent(origin: string, data: unknown): PlayerEvent | null {
  const message = parsePlayerMessage(origin, data);
  if (!message) {
    return null;
  }
  if (message.event === 'onReady') {
    return { type: 'ready' };
  }
  if (message.event === 'onError' && typeof message.info === 'number') {
    return { type: 'error', code: message.info };
  }
  return null;
}

export function hasPlaybackStarted(origin: string, data: unknown): boolean {
  const message = parsePlayerMessage(origin, data);
  return message?.event === 'onStateChange' && message.info === 1;
}
