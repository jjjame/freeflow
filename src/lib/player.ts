export interface PlayerReadyEvent {
  type: 'ready';
}

export interface PlayerErrorEvent {
  type: 'error';
  code: number | null;
}

export type PlayerEvent = PlayerReadyEvent | PlayerErrorEvent;

const embedOrigin = 'https://www.youtube-nocookie.com';

export function buildWatchUrl(videoId: string): string {
  const url = new URL('https://www.youtube.com/watch');
  url.searchParams.set('v', videoId);
  return url.toString();
}

export function buildEmbedUrl(videoId: string): string {
  return `${embedOrigin}/embed/${encodeURIComponent(videoId)}?enablejsapi=1`;
}

export function parsePlayerEvent(origin: string, data: unknown): PlayerEvent | null {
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
  const { event, info } = parsed as { event?: unknown; info?: unknown };
  if (event === 'onReady') {
    return { type: 'ready' };
  }
  if (event === 'onError' && typeof info === 'number') {
    return { type: 'error', code: info };
  }
  return null;
}
