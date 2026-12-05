import type { Logger } from './logger';

export interface UploadPlaylistItem {
  playlistItemId: string;
  videoId?: string;
  channelId?: string;
  title?: string;
  description?: string;
  liveBroadcastContent?: string;
}

export interface UploadsPage {
  items: UploadPlaylistItem[];
  nextPageToken: string | null;
}

export interface YoutubeVideo {
  videoId?: string;
  channelId?: string;
  title?: string;
  description?: string;
  duration?: string;
  liveBroadcastContent?: string;
  uploadStatus?: string;
  privacyStatus?: string;
  embeddable?: boolean | null;
}

export interface YoutubeClient {
  resolveUploadsPlaylistId(channelId: string): Promise<string>;
  listUploads(playlistId: string, pageToken?: string): Promise<UploadsPage>;
  getVideos(videoIds: string[]): Promise<YoutubeVideo[]>;
}

export interface YoutubeClientOptions {
  apiKey: string;
  baseUrl: string;
  fetch?: typeof fetch;
  logger?: Logger;
}

export class YoutubeRequestError extends Error {
  readonly code = 'request_failed';

  constructor() {
    super('YouTube request failed');
    this.name = 'YoutubeRequestError';
  }
}

export function createYoutubeClient(options: YoutubeClientOptions): YoutubeClient {
  void options;
  throw new Error('not implemented');
}
