import { readFileSync } from 'node:fs';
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

interface LookupProbe {
  status: 'resolved' | 'no_match' | 'unavailable';
  candidates: ChannelLookupCandidate[];
  reason?: ChannelLookupReason;
}

const defaultYoutubeApiBaseUrl = 'https://www.googleapis.com/youtube/v3';
const lookupTimeoutMilliseconds = 5000;
const fixtureFilePath = '.git/tech-lead/channel-lookup-fixtures.json';
const lookupStatuses = new Set(['resolved', 'no_match', 'unavailable']);
const lookupReasons = new Set(['missing_key', 'request_failed', 'invalid_response']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function decodeCandidate(value: unknown): ChannelLookupCandidate | null {
  if (!isRecord(value)) {
    return null;
  }
  const { channelId, displayName, handle } = value;
  if (typeof channelId !== 'string' || typeof displayName !== 'string') {
    return null;
  }
  if (handle !== null && typeof handle !== 'string') {
    return null;
  }
  return { channelId, displayName, handle };
}

function decodeFixtureEntry(value: unknown): ChannelLookupFixtureEntry | null {
  if (!isRecord(value) || typeof value.status !== 'string' || !lookupStatuses.has(value.status)) {
    return null;
  }
  const status = value.status as ChannelLookupFixtureEntry['status'];
  if (value.reason !== undefined) {
    if (typeof value.reason !== 'string' || !lookupReasons.has(value.reason)) {
      return null;
    }
  }
  const entry: ChannelLookupFixtureEntry = { status };
  if (value.reason !== undefined) {
    entry.reason = value.reason as ChannelLookupReason;
  }
  if (value.candidates !== undefined) {
    if (!Array.isArray(value.candidates)) {
      return null;
    }
    const candidates: ChannelLookupCandidate[] = [];
    for (const candidate of value.candidates) {
      const decoded = decodeCandidate(candidate);
      if (!decoded) {
        return null;
      }
      candidates.push(decoded);
    }
    entry.candidates = candidates;
  }
  return entry;
}

function decodeFixturesObject(value: unknown): ChannelLookupFixtures | null {
  if (!isRecord(value)) {
    return null;
  }
  const fixtures: ChannelLookupFixtures = {};
  for (const [key, entry] of Object.entries(value)) {
    const decoded = decodeFixtureEntry(entry);
    if (!decoded) {
      return null;
    }
    fixtures[key] = decoded;
  }
  return Object.keys(fixtures).length > 0 ? fixtures : null;
}

export function decodeChannelLookupFixtures(raw: string | undefined): ChannelLookupFixtures | null {
  if (raw === undefined || raw.trim() === '') {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  return decodeFixturesObject(parsed);
}

function fileFixtures(): ChannelLookupFixtures | null {
  try {
    return decodeChannelLookupFixtures(readFileSync(`${process.cwd()}/${fixtureFilePath}`, 'utf8'));
  } catch {
    return null;
  }
}

function fixturesFor(
  environment: Record<string, string | undefined>,
): ChannelLookupFixtures | null {
  if (environment.NODE_ENV === 'production') {
    return null;
  }
  return decodeChannelLookupFixtures(environment.YOUTUBE_CHANNEL_LOOKUP_FIXTURES) ?? fileFixtures();
}

function fixtureKeys(target: ChannelLookupTarget): string[] {
  if (target.target === 'handle') {
    return [`handle:${target.handle}`];
  }
  if (target.target === 'username') {
    return [`username:${target.username}`];
  }
  return [`handle:${target.name}`, `username:${target.name}`];
}

function fixtureProbe(fixtures: ChannelLookupFixtures, key: string): LookupProbe {
  const entry = fixtures[key];
  if (!entry || entry.status === 'no_match') {
    return { status: 'no_match', candidates: [] };
  }
  if (entry.status === 'unavailable') {
    return {
      status: 'unavailable',
      candidates: [],
      reason: entry.reason ?? 'request_failed',
    };
  }
  const candidates = entry.candidates ?? [];
  return candidates.length > 0
    ? { status: 'resolved', candidates }
    : { status: 'no_match', candidates: [] };
}

function handleFromCustomUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  let path = trimmed;
  try {
    path = new URL(trimmed).pathname;
  } catch {
    path = trimmed;
  }
  const segment = path.split('/').filter(Boolean).at(-1) ?? '';
  const handle = segment.replace(/^@/, '').toLowerCase();
  return handle || null;
}

function candidateHandle(snippet: Record<string, unknown>): string | null | undefined {
  if (snippet.customUrl === undefined || snippet.customUrl === null) {
    return undefined;
  }
  return typeof snippet.customUrl === 'string' ? handleFromCustomUrl(snippet.customUrl) : undefined;
}

function decodeItems(value: unknown): ChannelLookupCandidate[] | null {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    return null;
  }
  const candidates: ChannelLookupCandidate[] = [];
  for (const item of value.items) {
    if (!isRecord(item) || typeof item.id !== 'string' || !isRecord(item.snippet)) {
      return null;
    }
    if (typeof item.snippet.title !== 'string') {
      return null;
    }
    if (
      item.snippet.customUrl !== undefined &&
      item.snippet.customUrl !== null &&
      typeof item.snippet.customUrl !== 'string'
    ) {
      return null;
    }
    const handle = candidateHandle(item.snippet);
    if (handle === undefined) {
      candidates.push({ channelId: item.id, displayName: item.snippet.title, handle: null });
    } else {
      candidates.push({ channelId: item.id, displayName: item.snippet.title, handle });
    }
  }
  return candidates;
}

async function fetchProbe(
  target: ChannelLookupTarget,
  targetSource: ChannelLookupSource,
  apiKey: string,
  baseUrl: string,
  fetchImpl: typeof fetch,
): Promise<LookupProbe> {
  const parameter = targetSource === 'username' ? 'forUsername' : 'forHandle';
  const value =
    target.target === 'username'
      ? target.username
      : target.target === 'handle'
        ? target.handle
        : target.name;
  const endpoint = new URL(`${baseUrl.replace(/\/+$/, '')}/channels`);
  endpoint.searchParams.set('part', 'snippet');
  endpoint.searchParams.set(parameter, value || '');
  endpoint.searchParams.set('key', apiKey);

  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      signal: AbortSignal.timeout(lookupTimeoutMilliseconds),
    });
  } catch {
    return { status: 'unavailable', candidates: [], reason: 'request_failed' };
  }
  if (!response.ok) {
    return { status: 'unavailable', candidates: [], reason: 'request_failed' };
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { status: 'unavailable', candidates: [], reason: 'invalid_response' };
  }
  const candidates = decodeItems(body);
  if (!candidates) {
    return { status: 'unavailable', candidates: [], reason: 'invalid_response' };
  }
  if (candidates.length === 0) {
    return { status: 'no_match', candidates: [] };
  }
  if (targetSource === 'handle' && target.target === 'handle') {
    return {
      status: 'resolved',
      candidates: candidates.map((candidate) => ({
        ...candidate,
        handle: candidate.handle ?? target.handle,
      })),
    };
  }
  return { status: 'resolved', candidates };
}

function mergeCandidates(probes: LookupProbe[]): ChannelLookupCandidate[] {
  const candidates = new Map<string, ChannelLookupCandidate>();
  for (const probe of probes) {
    for (const candidate of probe.candidates) {
      if (!candidates.has(candidate.channelId)) {
        candidates.set(candidate.channelId, candidate);
      }
    }
  }
  return [...candidates.values()];
}

function unavailableReason(probes: LookupProbe[]): ChannelLookupReason {
  return probes.find((probe) => probe.status === 'unavailable')?.reason ?? 'request_failed';
}

export async function resolveChannelLookup(
  target: ChannelLookupTarget,
  options: ChannelLookupOptions = {},
): Promise<ChannelLookupResult> {
  const environment = options.env ?? process.env;
  const fixtures = fixturesFor(environment);
  const source = target.target;

  if (fixtures) {
    const probes = fixtureKeys(target).map((key) => fixtureProbe(fixtures, key));
    const candidates = mergeCandidates(probes);
    if (candidates.length > 0) {
      return { status: 'resolved', source, candidates };
    }
    const unavailable = probes.find((probe) => probe.status === 'unavailable');
    if (unavailable) {
      return { status: 'unavailable', source, reason: unavailable.reason ?? 'request_failed' };
    }
    return { status: 'no_match', source };
  }

  const apiKey = options.apiKey?.trim();
  if (!apiKey) {
    options.logger?.warn('channel.lookup.failed', { reason: 'missing_key', source });
    return { status: 'unavailable', source, reason: 'missing_key' };
  }
  const baseUrl = options.baseUrl?.trim() || defaultYoutubeApiBaseUrl;
  const fetchImpl = options.fetch ?? fetch;

  let probes: LookupProbe[];
  if (target.target === 'custom') {
    const handleProbe = await fetchProbe(
      { target: 'handle', handle: target.name },
      'handle',
      apiKey,
      baseUrl,
      fetchImpl,
    );
    const usernameProbe = await fetchProbe(
      { target: 'username', username: target.name },
      'username',
      apiKey,
      baseUrl,
      fetchImpl,
    );
    probes = [handleProbe, usernameProbe];
  } else {
    probes = [await fetchProbe(target, source, apiKey, baseUrl, fetchImpl)];
  }

  const candidates = mergeCandidates(probes);
  if (candidates.length > 0) {
    return { status: 'resolved', source, candidates };
  }
  if (probes.some((probe) => probe.status === 'unavailable')) {
    const reason = unavailableReason(probes);
    options.logger?.warn('channel.lookup.failed', { reason, source });
    return { status: 'unavailable', source, reason };
  }
  return { status: 'no_match', source };
}
