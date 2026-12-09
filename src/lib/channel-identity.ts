export type ChannelUrlParseResult =
  | { status: 'ok'; channelId: string }
  | { status: 'manual-required'; channelId: string }
  | { status: 'invalid'; reason: 'empty' | 'unsupported' | 'malformed' };

export type ManualChannelIdParseResult =
  | { status: 'ok'; channelId: string }
  | { status: 'invalid'; reason: 'empty' | 'malformed' };

const canonicalChannelIdPattern = /^UC[A-Za-z0-9_-]{22}$/;
const youtubeHosts = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);

function normalize(value: string): string {
  return value.normalize('NFKC').trim();
}

function unsupported(): ChannelUrlParseResult {
  return { status: 'invalid', reason: 'unsupported' };
}

function malformed(): ChannelUrlParseResult {
  return { status: 'invalid', reason: 'malformed' };
}

export function isCanonicalChannelId(value: string): boolean {
  return canonicalChannelIdPattern.test(value);
}

export function parseChannelUrlInput(value: string): ChannelUrlParseResult {
  const input = normalize(value);
  if (!input) {
    return { status: 'invalid', reason: 'empty' };
  }
  if (isCanonicalChannelId(input)) {
    return { status: 'manual-required', channelId: input };
  }

  const scheme = input.match(/^([A-Za-z][A-Za-z0-9+.-]*):\/\//);
  let url: URL;
  if (scheme) {
    if (!/^https?$/i.test(scheme[1] ?? '')) {
      return unsupported();
    }
    try {
      url = new URL(input);
    } catch {
      return unsupported();
    }
  } else {
    if (!/^(?:www\.|m\.)?youtube\.com(?:[/?#]|$)/i.test(input)) {
      return unsupported();
    }
    try {
      url = new URL(`https://${input}`);
    } catch {
      return unsupported();
    }
  }

  if (!youtubeHosts.has(url.hostname.toLowerCase())) {
    return unsupported();
  }

  const channelPath = url.pathname.match(/^\/channel\/([^/]+)\/?$/);
  if (!channelPath) {
    return /^\/channel(?:\/|$)/.test(url.pathname) ? malformed() : unsupported();
  }

  const channelId = channelPath[1] ?? '';
  if (!isCanonicalChannelId(channelId)) {
    return malformed();
  }
  return { status: 'ok', channelId };
}

export function parseManualChannelId(value: string): ManualChannelIdParseResult {
  const input = normalize(value);
  if (!input) {
    return { status: 'invalid', reason: 'empty' };
  }
  if (!isCanonicalChannelId(input)) {
    return { status: 'invalid', reason: 'malformed' };
  }
  return { status: 'ok', channelId: input };
}
