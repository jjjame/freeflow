export type ChannelUrlParseResult =
  | { status: 'ok'; target: 'channel-id'; channelId: string }
  | { status: 'ok'; target: 'handle'; handle: string }
  | { status: 'ok'; target: 'username'; username: string }
  | { status: 'ok'; target: 'custom'; name: string }
  | { status: 'manual-required'; channelId: string }
  | { status: 'invalid'; reason: 'empty' | 'unsupported' | 'malformed' };

export type ManualChannelIdParseResult =
  | { status: 'ok'; channelId: string }
  | { status: 'invalid'; reason: 'empty' | 'malformed' };

const canonicalChannelIdPattern = /^UC[A-Za-z0-9_-]{22}$/;
const handlePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const youtubeHosts = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);
const reservedPaths = new Set([
  'watch',
  'playlist',
  'shorts',
  'embed',
  'results',
  'feed',
  'channel',
  'user',
  'c',
]);

function normalize(value: string): string {
  return value.normalize('NFKC').trim();
}

function unsupported(): ChannelUrlParseResult {
  return { status: 'invalid', reason: 'unsupported' };
}

function malformed(): ChannelUrlParseResult {
  return { status: 'invalid', reason: 'malformed' };
}

function normalizeHandle(value: string): string | null {
  const candidate = value.replace(/^@/, '').toLowerCase();
  return handlePattern.test(candidate) ? candidate : null;
}

function pathName(value: string): string | null {
  if (!value || value.includes('%')) {
    return null;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return null;
  }
  return handlePattern.test(decoded) ? decoded : null;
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
  const hasYoutubeHostPrefix = /^(?:www\.|m\.)?youtube\.com(?:[/?#]|$)/i.test(input);

  if (!scheme && !hasYoutubeHostPrefix) {
    const handle = normalizeHandle(input);
    return handle ? { status: 'ok', target: 'handle', handle } : unsupported();
  }

  if (scheme && !/^https?$/i.test(scheme[1] ?? '')) {
    return unsupported();
  }

  let url: URL;
  try {
    url = new URL(scheme ? input : `https://${input}`);
  } catch {
    return unsupported();
  }

  if (!youtubeHosts.has(url.hostname.toLowerCase())) {
    return unsupported();
  }

  const channelPath = url.pathname.match(/^\/channel\/([^/]+)\/?$/);
  if (channelPath) {
    const channelId = channelPath[1] ?? '';
    return isCanonicalChannelId(channelId)
      ? { status: 'ok', target: 'channel-id', channelId }
      : malformed();
  }
  if (/^\/channel(?:\/|$)/.test(url.pathname)) {
    return malformed();
  }

  const handlePath = url.pathname.match(/^\/@([^/]+)\/?$/);
  if (handlePath) {
    const handle = normalizeHandle(handlePath[1] ?? '');
    return handle ? { status: 'ok', target: 'handle', handle } : unsupported();
  }

  const usernamePath = url.pathname.match(/^\/user\/([^/]+)\/?$/);
  if (usernamePath) {
    const username = pathName(usernamePath[1] ?? '');
    return username ? { status: 'ok', target: 'username', username } : malformed();
  }

  const customPath = url.pathname.match(/^\/c\/([^/]+)\/?$/);
  if (customPath) {
    const name = pathName(customPath[1] ?? '');
    return name ? { status: 'ok', target: 'custom', name } : malformed();
  }

  const bareNamePath = url.pathname.match(/^\/([^/]+)\/?$/);
  if (bareNamePath) {
    const name = pathName(bareNamePath[1] ?? '');
    if (!name || reservedPaths.has(name.toLowerCase())) {
      return name ? unsupported() : malformed();
    }
    return { status: 'ok', target: 'custom', name };
  }

  return unsupported();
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
