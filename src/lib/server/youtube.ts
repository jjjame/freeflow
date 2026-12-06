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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function stringField(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function recordField(value: unknown, key: string): Record<string, unknown> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const field = value[key];
  return isRecord(field) ? field : undefined;
}

function arrayField(value: unknown, key: string): unknown[] {
  if (!isRecord(value)) {
    return [];
  }
  const field = value[key];
  return Array.isArray(field) ? field : [];
}

function requiredItemsField(value: unknown): unknown[] {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new YoutubeRequestError();
  }
  return value.items;
}

export function createYoutubeClient(options: YoutubeClientOptions): YoutubeClient {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const fetchImpl = options.fetch ?? fetch;

  function buildUrl(path: string, params: Record<string, string | undefined>): URL {
    const url = new URL(`${baseUrl}/${path}`);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) {
        url.searchParams.set(key, value);
      }
    }
    url.searchParams.set('key', options.apiKey);
    return url;
  }

  async function requestJson(url: URL): Promise<unknown> {
    let response: Response;
    try {
      response = await fetchImpl(url.toString());
    } catch {
      throw new YoutubeRequestError();
    }
    if (!response.ok) {
      throw new YoutubeRequestError();
    }
    try {
      return await response.json();
    } catch {
      throw new YoutubeRequestError();
    }
  }

  return {
    async resolveUploadsPlaylistId(channelId) {
      const url = buildUrl('channels', { part: 'contentDetails', id: channelId });
      const body = await requestJson(url);
      const firstItem = arrayField(body, 'items')[0];
      const relatedPlaylists = recordField(
        recordField(firstItem, 'contentDetails'),
        'relatedPlaylists',
      );
      const uploads = stringField(relatedPlaylists?.uploads);
      if (!uploads) {
        throw new YoutubeRequestError();
      }
      return uploads;
    },

    async listUploads(playlistId, pageToken) {
      const url = buildUrl('playlistItems', {
        part: 'snippet,contentDetails',
        playlistId,
        pageToken,
      });
      const body = await requestJson(url);
      const items = requiredItemsField(body).map((item): UploadPlaylistItem => {
        const snippet = recordField(item, 'snippet') ?? {};
        const contentDetails = recordField(item, 'contentDetails') ?? {};
        const resourceId = recordField(snippet, 'resourceId') ?? {};
        return {
          playlistItemId: stringField(isRecord(item) ? item.id : undefined) ?? '',
          videoId: stringField(contentDetails.videoId) ?? stringField(resourceId.videoId),
          channelId: stringField(snippet.channelId),
          title: stringField(snippet.title),
          description: stringField(snippet.description),
          liveBroadcastContent: stringField(snippet.liveBroadcastContent),
        };
      });
      const nextPageToken =
        isRecord(body) && typeof body.nextPageToken === 'string' ? body.nextPageToken : null;
      return { items, nextPageToken };
    },

    async getVideos(videoIds) {
      const url = buildUrl('videos', {
        part: 'snippet,contentDetails,status',
        id: videoIds.join(','),
      });
      const body = await requestJson(url);
      return requiredItemsField(body).map((item): YoutubeVideo => {
        const snippet = recordField(item, 'snippet') ?? {};
        const contentDetails = recordField(item, 'contentDetails') ?? {};
        const status = recordField(item, 'status') ?? {};
        const videoId = stringField(isRecord(item) ? item.id : undefined);
        if (!videoId) {
          throw new YoutubeRequestError();
        }
        return {
          videoId,
          channelId: stringField(snippet.channelId),
          title: stringField(snippet.title),
          description: stringField(snippet.description),
          duration: stringField(contentDetails.duration),
          liveBroadcastContent: stringField(snippet.liveBroadcastContent),
          uploadStatus: stringField(status.uploadStatus),
          privacyStatus: stringField(status.privacyStatus),
          embeddable: typeof status.embeddable === 'boolean' ? status.embeddable : null,
        };
      });
    },
  };
}
