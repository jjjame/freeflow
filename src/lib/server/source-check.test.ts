import { describe, expect, it } from 'vitest';
import {
  classifySourceAvailability,
  isSourceCheckConfigured,
  resolveSourceCheckClient,
  type SourceCheckClientOptions,
} from './source-check';
import { YoutubeRequestError, type YoutubeClient, type YoutubeVideo } from './youtube';

function video(overrides: Partial<YoutubeVideo> = {}): YoutubeVideo {
  return {
    videoId: 'sourceVid01',
    channelId: 'UCfixtureClearChannel001',
    title: 'Fixture Source',
    description: 'Fixture description',
    duration: 'PT10M',
    liveBroadcastContent: 'none',
    uploadStatus: 'processed',
    privacyStatus: 'public',
    embeddable: true,
    ...overrides,
  };
}

const unaffectedClient: YoutubeClient = {
  async resolveUploadsPlaylistId() {
    return 'UU-supplied';
  },
  async listUploads() {
    return { items: [], nextPageToken: null };
  },
  async getVideos() {
    return [];
  },
};

describe('source availability classification', () => {
  it('confirms availability for a public processed embeddable video', () => {
    expect(classifySourceAvailability('sourceVid01', [video()])).toBe('available');
  });

  it('confirms availability when uploadStatus is absent', () => {
    expect(classifySourceAvailability('sourceVid01', [video({ uploadStatus: undefined })])).toBe(
      'available',
    );
  });

  it('confirms availability when embeddable is null rather than false', () => {
    expect(classifySourceAvailability('sourceVid01', [video({ embeddable: null })])).toBe(
      'available',
    );
  });

  it('confirms unavailability when privacyStatus is not public', () => {
    expect(classifySourceAvailability('sourceVid01', [video({ privacyStatus: 'private' })])).toBe(
      'unavailable',
    );
  });

  it('confirms unavailability when privacyStatus is unlisted', () => {
    expect(classifySourceAvailability('sourceVid01', [video({ privacyStatus: 'unlisted' })])).toBe(
      'unavailable',
    );
  });

  it.each(['deleted', 'failed', 'rejected'])(
    'confirms unavailability for uploadStatus %s',
    (uploadStatus) => {
      expect(classifySourceAvailability('sourceVid01', [video({ uploadStatus })])).toBe(
        'unavailable',
      );
    },
  );

  it('confirms unavailability when embedding is disabled', () => {
    expect(classifySourceAvailability('sourceVid01', [video({ embeddable: false })])).toBe(
      'unavailable',
    );
  });

  it.each(['live', 'upcoming'])(
    'confirms unavailability for liveBroadcastContent %s',
    (liveBroadcastContent) => {
      expect(classifySourceAvailability('sourceVid01', [video({ liveBroadcastContent })])).toBe(
        'unavailable',
      );
    },
  );

  it('confirms unavailability when the requested video is absent from an empty valid response', () => {
    expect(classifySourceAvailability('sourceVid01', [])).toBe('unavailable');
  });

  it('confirms unavailability when the valid response contains only another video id', () => {
    expect(classifySourceAvailability('sourceVid01', [video({ videoId: 'otherVid001' })])).toBe(
      'unavailable',
    );
  });

  it('treats a missing response as unknown', () => {
    expect(classifySourceAvailability('sourceVid01', undefined)).toBe('unknown');
  });

  it('treats a present video without a privacy status as unknown', () => {
    expect(classifySourceAvailability('sourceVid01', [video({ privacyStatus: undefined })])).toBe(
      'unknown',
    );
  });

  it('treats a present video without a video identity as unknown', () => {
    expect(classifySourceAvailability('sourceVid01', [video({ videoId: undefined })])).toBe(
      'unknown',
    );
  });
});

describe('source check client resolution', () => {
  const fixtureEnv: SourceCheckClientOptions = {
    env: {
      NODE_ENV: 'test',
      YOUTUBE_SOURCE_CHECK_FIXTURES: JSON.stringify({
        sourceVid01: ['unavailable', 'available', 'error'],
      }),
    },
  };

  it('returns the caller-supplied client unchanged', () => {
    expect(resolveSourceCheckClient({ env: { NODE_ENV: 'test' }, client: unaffectedClient })).toBe(
      unaffectedClient,
    );
  });

  it('ignores the fixture mapping in production', () => {
    expect(
      resolveSourceCheckClient({
        env: {
          NODE_ENV: 'production',
          YOUTUBE_SOURCE_CHECK_FIXTURES: JSON.stringify({ sourceVid01: ['unavailable'] }),
        },
      }),
    ).toBeNull();
  });

  it('uses the official YouTube API host in production despite an untrusted base URL', async () => {
    const requested: string[] = [];
    const captureFetch = (async (input: RequestInfo | URL) => {
      requested.push(String(input));
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;
    const resolved = resolveSourceCheckClient({
      env: {
        NODE_ENV: 'production',
        YOUTUBE_API_KEY: 'source-check-production-key',
        YOUTUBE_API_BASE_URL: 'https://attacker.example/youtube/v3',
      },
      fetch: captureFetch,
    });
    expect(resolved).not.toBeNull();
    const client = resolved as YoutubeClient;

    await client.getVideos(['sourceVid01']);

    expect(requested).toHaveLength(1);
    const request = new URL(requested[0]);
    expect(request.hostname).toBe('www.googleapis.com');
    expect(request.pathname).toBe('/youtube/v3/videos');
  });

  it('reports whether a source-check client is configured', () => {
    expect(isSourceCheckConfigured({})).toBe(false);
    expect(isSourceCheckConfigured({ YOUTUBE_API_KEY: 'source-check-key' })).toBe(true);
  });

  it('consumes fixture outcomes one entry per check', async () => {
    const resolved = resolveSourceCheckClient(fixtureEnv);
    expect(resolved).not.toBeNull();
    const client = resolved as YoutubeClient;

    const first = await client.getVideos(['sourceVid01']);
    expect(classifySourceAvailability('sourceVid01', first)).toBe('unavailable');

    const second = await client.getVideos(['sourceVid01']);
    expect(classifySourceAvailability('sourceVid01', second)).toBe('available');

    await expect(client.getVideos(['sourceVid01'])).rejects.toBeInstanceOf(YoutubeRequestError);
  });
});
