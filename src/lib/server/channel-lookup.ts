import type { Logger } from './logger';

export interface ChannelLookupCandidate {
  channelId: string;
  displayName: string;
  handle: string | null;
}

export type ChannelLookupTarget =
  | { target: 'handle'; handle: string }
  | { target: 'username'; username: string }
  | { target: 'custom'; name: string };

export type ChannelLookupSource = 'handle' | 'username' | 'custom';

export type ChannelLookupReason = 'missing_key' | 'request_failed' | 'invalid_response';

export type ChannelLookupResult =
  | {
      status: 'resolved';
      source: ChannelLookupSource;
      candidates: ChannelLookupCandidate[];
    }
  | { status: 'no_match'; source: ChannelLookupSource }
  | {
      status: 'unavailable';
      source: ChannelLookupSource;
      reason: ChannelLookupReason;
    };

export interface ChannelLookupOptions {
  apiKey?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  logger?: Logger;
  env?: Record<string, string | undefined>;
}

export interface ChannelLookupFixtureEntry {
  status: 'resolved' | 'no_match' | 'unavailable';
  reason?: ChannelLookupReason;
  candidates?: ChannelLookupCandidate[];
}

export type ChannelLookupFixtures = Record<string, ChannelLookupFixtureEntry>;

export function decodeChannelLookupFixtures(raw: string | undefined): ChannelLookupFixtures | null {
  throw new Error('not implemented');
}

export async function resolveChannelLookup(
  target: ChannelLookupTarget,
  options: ChannelLookupOptions = {},
): Promise<ChannelLookupResult> {
  throw new Error('not implemented');
}
