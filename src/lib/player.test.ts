import { describe, expect, it } from 'vitest';
import { buildEmbedUrl, buildWatchUrl, parsePlayerEvent } from './player';

const oddVideoId = 'a b/c?d&e#f';
const encodedOddVideoId = 'a%20b%2Fc%3Fd%26e%23f';

describe('buildWatchUrl', () => {
  it('builds the official YouTube watch URL for a video id', () => {
    expect(buildWatchUrl('synthetic-published-video')).toBe(
      'https://www.youtube.com/watch?v=synthetic-published-video',
    );
  });

  it('keeps an odd video id intact as the watch query value', () => {
    const url = new URL(buildWatchUrl(oddVideoId));
    expect(url.origin).toBe('https://www.youtube.com');
    expect(url.pathname).toBe('/watch');
    expect(url.searchParams.get('v')).toBe(oddVideoId);
  });
});

describe('buildEmbedUrl', () => {
  it('builds a privacy-enhanced embed URL for a video id', () => {
    const url = new URL(buildEmbedUrl('synthetic-published-video'));
    expect(url.origin).toBe('https://www.youtube-nocookie.com');
    expect(url.pathname).toBe('/embed/synthetic-published-video');
  });

  it('encodes an odd video id into the embed path', () => {
    const url = new URL(buildEmbedUrl(oddVideoId));
    expect(url.origin).toBe('https://www.youtube-nocookie.com');
    expect(url.pathname).toBe(`/embed/${encodedOddVideoId}`);
    expect(url.pathname).not.toContain('?');
    expect(url.pathname).not.toContain('#');
  });

  it('never builds an embed URL on the main YouTube host', () => {
    expect(new URL(buildEmbedUrl('synthetic-published-video')).hostname).toBe(
      'www.youtube-nocookie.com',
    );
  });
});

describe('parsePlayerEvent', () => {
  const trustedOrigin = 'https://www.youtube-nocookie.com';

  it('parses a ready event from the exact privacy-enhanced origin', () => {
    expect(parsePlayerEvent(trustedOrigin, JSON.stringify({ event: 'onReady', info: {} }))).toEqual({
      type: 'ready',
    });
  });

  it('parses an error event with its numeric code from the trusted origin', () => {
    expect(parsePlayerEvent(trustedOrigin, JSON.stringify({ event: 'onError', info: 150 }))).toEqual(
      { type: 'error', code: 150 },
    );
  });

  it('rejects a message from the main YouTube host', () => {
    expect(
      parsePlayerEvent('https://www.youtube.com', JSON.stringify({ event: 'onError', info: 150 })),
    ).toBeNull();
  });

  it('rejects a lookalike origin that only contains the trusted host', () => {
    expect(
      parsePlayerEvent(
        'https://www.youtube-nocookie.com.example',
        JSON.stringify({ event: 'onError', info: 150 }),
      ),
    ).toBeNull();
  });

  it('rejects an insecure origin', () => {
    expect(
      parsePlayerEvent(
        'http://www.youtube-nocookie.com',
        JSON.stringify({ event: 'onError', info: 150 }),
      ),
    ).toBeNull();
  });

  it('rejects a malformed payload from the trusted origin', () => {
    expect(parsePlayerEvent(trustedOrigin, '{')).toBeNull();
  });

  it('rejects a non-string payload from the trusted origin', () => {
    expect(parsePlayerEvent(trustedOrigin, 150)).toBeNull();
  });

  it('ignores an unrelated player event from the trusted origin', () => {
    expect(
      parsePlayerEvent(trustedOrigin, JSON.stringify({ event: 'onStateChange', info: 1 })),
    ).toBeNull();
  });

  it('ignores a message without an event name', () => {
    expect(parsePlayerEvent(trustedOrigin, JSON.stringify({ info: 150 }))).toBeNull();
  });
});
