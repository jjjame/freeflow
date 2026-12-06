export interface PlayerReadyEvent {
  type: 'ready';
}

export interface PlayerErrorEvent {
  type: 'error';
  code: number | null;
}

export type PlayerEvent = PlayerReadyEvent | PlayerErrorEvent;

export function buildWatchUrl(videoId: string): string {
  throw new Error('not implemented');
}

export function buildEmbedUrl(videoId: string): string {
  throw new Error('not implemented');
}

export function parsePlayerEvent(origin: string, data: unknown): PlayerEvent | null {
  throw new Error('not implemented');
}
