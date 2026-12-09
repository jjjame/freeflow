export type ChannelUrlParseResult =
  | { status: 'ok'; channelId: string }
  | { status: 'manual-required'; channelId: string }
  | { status: 'invalid'; reason: 'empty' | 'unsupported' | 'malformed' };

export type ManualChannelIdParseResult =
  | { status: 'ok'; channelId: string }
  | { status: 'invalid'; reason: 'empty' | 'malformed' };

export function isCanonicalChannelId(value: string): boolean {
  void value;
  throw new Error('not implemented');
}

export function parseChannelUrlInput(value: string): ChannelUrlParseResult {
  void value;
  throw new Error('not implemented');
}

export function parseManualChannelId(value: string): ManualChannelIdParseResult {
  void value;
  throw new Error('not implemented');
}
