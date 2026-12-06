import { createServer, type ServerResponse } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import {
  FIXTURE_CHANNEL_ID,
  FIXTURE_UPLOADS_PLAYLIST_ID,
  FIXTURE_VIDEO_IDS,
  clearUpload,
  uncertainUpload,
} from '../../../tests/fixtures/youtube';
import { createYoutubeClient } from './youtube';

const apiKey = 'fixture-api-key-marker';
const servers: Array<{ close: () => Promise<void> }> = [];

interface FixtureServer {
  baseUrl: string;
  requests: URL[];
  close: () => Promise<void>;
}

async function startFixtureServer(
  respond: (url: URL, response: ServerResponse) => void,
): Promise<FixtureServer> {
  const requests: URL[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    requests.push(url);
    respond(url, response);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (typeof address !== 'object' || address === null) {
    throw new Error('Expected the fixture server to bind a port');
  }
  const fixtureServer: FixtureServer = {
    baseUrl: `http://127.0.0.1:${address.port}`,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
  servers.push(fixtureServer);
  return fixtureServer;
}

function sendJson(response: ServerResponse, body: unknown, status = 200): void {
  response.statusCode = status;
  response.setHeader('content-type', 'application/json');
  response.end(JSON.stringify(body));
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

describe('YouTube HTTP client', () => {
  it('resolves the uploads playlist with the documented channels request', async () => {
    const server = await startFixtureServer((_url, response) => {
      sendJson(response, {
        items: [{ contentDetails: { relatedPlaylists: { uploads: FIXTURE_UPLOADS_PLAYLIST_ID } } }],
      });
    });
    const fetchCalls: string[] = [];
    const injectedFetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls.push(String(input));
      return fetch(input, init);
    }) as typeof fetch;
    const client = createYoutubeClient({
      apiKey,
      baseUrl: `${server.baseUrl}/youtube/v3`,
      fetch: injectedFetch,
    });

    const playlistId = await client.resolveUploadsPlaylistId(FIXTURE_CHANNEL_ID);

    expect(playlistId).toBe(FIXTURE_UPLOADS_PLAYLIST_ID);
    expect(fetchCalls).toHaveLength(1);
    expect(server.requests).toHaveLength(1);
    const request = server.requests[0];
    expect(request?.pathname).toBe('/youtube/v3/channels');
    expect(request?.searchParams.get('part')).toBe('contentDetails');
    expect(request?.searchParams.get('id')).toBe(FIXTURE_CHANNEL_ID);
    expect(request?.searchParams.get('key')).toBe(apiKey);
  });

  it('lists uploads with the documented playlist request and pagination token', async () => {
    const firstUpload = clearUpload();
    const secondUpload = uncertainUpload();
    const server = await startFixtureServer((url, response) => {
      if (url.searchParams.get('pageToken') === 'page-2') {
        sendJson(response, { items: [secondUpload.playlistItem] });
        return;
      }
      sendJson(response, {
        items: [firstUpload.playlistItem],
        nextPageToken: 'page-2',
      });
    });
    const client = createYoutubeClient({
      apiKey,
      baseUrl: `${server.baseUrl}/youtube/v3`,
    });

    const firstPage = await client.listUploads('UU-playlist');
    const secondPage = await client.listUploads('UU-playlist', 'page-2');

    expect(firstPage).toEqual({
      items: [
        {
          playlistItemId: firstUpload.playlistItem.id,
          videoId: FIXTURE_VIDEO_IDS.clear,
          channelId: FIXTURE_CHANNEL_ID,
          title: 'Clear Morning Routine',
          description: 'A steady flow practice',
          liveBroadcastContent: 'none',
        },
      ],
      nextPageToken: 'page-2',
    });
    expect(secondPage).toEqual({
      items: [
        {
          playlistItemId: secondUpload.playlistItem.id,
          videoId: FIXTURE_VIDEO_IDS.uncertain,
          channelId: FIXTURE_CHANNEL_ID,
          title: 'Quiet Evening Session',
          description: 'A calm wind down',
          liveBroadcastContent: 'none',
        },
      ],
      nextPageToken: null,
    });
    expect(server.requests).toHaveLength(2);
    const firstRequest = server.requests[0];
    expect(firstRequest?.pathname).toBe('/youtube/v3/playlistItems');
    expect(firstRequest?.searchParams.get('part')).toBe('snippet,contentDetails');
    expect(firstRequest?.searchParams.get('playlistId')).toBe('UU-playlist');
    expect(firstRequest?.searchParams.get('key')).toBe(apiKey);
    expect(firstRequest?.searchParams.get('pageToken')).toBeNull();
    const secondRequest = server.requests[1];
    expect(secondRequest?.searchParams.get('pageToken')).toBe('page-2');
  });

  it('fetches video details in the documented batch request', async () => {
    const upload = clearUpload();
    const server = await startFixtureServer((_url, response) => {
      sendJson(response, { items: [upload.video] });
    });
    const client = createYoutubeClient({
      apiKey,
      baseUrl: `${server.baseUrl}/youtube/v3`,
    });

    const videos = await client.getVideos([FIXTURE_VIDEO_IDS.clear, 'secondVid01']);

    expect(videos).toEqual([
      {
        videoId: FIXTURE_VIDEO_IDS.clear,
        channelId: FIXTURE_CHANNEL_ID,
        title: 'Clear Morning Routine',
        description: 'A steady flow practice',
        duration: 'PT12M34S',
        liveBroadcastContent: 'none',
        uploadStatus: 'processed',
        privacyStatus: 'public',
        embeddable: true,
      },
    ]);
    expect(server.requests).toHaveLength(1);
    const request = server.requests[0];
    expect(request?.pathname).toBe('/youtube/v3/videos');
    expect(request?.searchParams.get('part')).toBe('snippet,contentDetails,status');
    expect(request?.searchParams.get('id')).toBe(`${FIXTURE_VIDEO_IDS.clear},secondVid01`);
    expect(request?.searchParams.get('key')).toBe(apiKey);
  });

  it.each([
    { name: 'a missing items array', body: {} },
    { name: 'a null items field', body: { items: null } },
    { name: 'a non-array items field', body: { items: { videoId: FIXTURE_VIDEO_IDS.clear } } },
  ])('maps $name to request_failed', async ({ body }) => {
    const server = await startFixtureServer((_url, response) => {
      sendJson(response, body);
    });
    const client = createYoutubeClient({
      apiKey,
      baseUrl: `${server.baseUrl}/youtube/v3`,
    });

    const error = await client
      .getVideos([FIXTURE_VIDEO_IDS.clear])
      .catch((caught: unknown) => caught);

    expect(error).toMatchObject({ code: 'request_failed' });
  });

  it('returns the present items when a requested video id is absent', async () => {
    const upload = clearUpload();
    const server = await startFixtureServer((_url, response) => {
      sendJson(response, { items: [upload.video] });
    });
    const client = createYoutubeClient({
      apiKey,
      baseUrl: `${server.baseUrl}/youtube/v3`,
    });

    const videos = await client.getVideos([FIXTURE_VIDEO_IDS.clear, FIXTURE_VIDEO_IDS.uncertain]);

    expect(videos.map((video) => video.videoId)).toEqual([FIXTURE_VIDEO_IDS.clear]);
  });

  it.each([
    { name: 'a missing items array', body: {} },
    { name: 'a null items field', body: { items: null } },
    { name: 'a non-array items field', body: { items: {} } },
  ])('maps a playlistItems response with $name to request_failed', async ({ body }) => {
    const server = await startFixtureServer((_url, response) => {
      sendJson(response, body);
    });
    const client = createYoutubeClient({
      apiKey,
      baseUrl: `${server.baseUrl}/youtube/v3`,
    });

    const error = await client.listUploads('UU-playlist').catch((caught: unknown) => caught);

    expect(error).toMatchObject({ code: 'request_failed' });
  });

  it.each([
    { name: 'malformed JSON', status: 200, body: 'not-json' },
    {
      name: 'a server error',
      status: 500,
      body: JSON.stringify({ error: { message: 'title-marker description-marker' } }),
    },
  ])('maps $name to request_failed without exposing the key', async ({ status, body }) => {
    const server = await startFixtureServer((_url, response) => {
      response.statusCode = status;
      response.setHeader('content-type', 'application/json');
      response.end(body);
    });
    const client = createYoutubeClient({
      apiKey,
      baseUrl: `${server.baseUrl}/youtube/v3`,
    });

    const error = await client
      .getVideos([FIXTURE_VIDEO_IDS.clear])
      .catch((caught: unknown) => caught);

    expect(error).toMatchObject({ code: 'request_failed' });
    const rendered = String(error);
    expect(rendered).not.toContain(apiKey);
    expect(rendered).not.toContain('title-marker');
    expect(rendered).not.toContain('description-marker');
  });
});
