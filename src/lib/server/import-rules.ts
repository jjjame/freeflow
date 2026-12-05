import type { TagKind } from '../taxonomy';

export type ImportClassification = 'clear' | 'uncertain';

export type ImportIssueReason =
  | 'invalid_metadata'
  | 'missing_identity'
  | 'missing_title'
  | 'non_positive_duration'
  | 'live_or_upcoming'
  | 'source_not_public'
  | 'source_deleted'
  | 'not_embeddable'
  | 'identity_conflict'
  | 'request_failed';

export interface SourceText {
  title: string;
  description: string;
}

export interface SourceCandidate {
  playlistItemId: string;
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

export interface ValidatedSource {
  playlistItemId: string;
  videoId: string;
  channelId: string;
  title: string;
  description: string;
  durationSeconds: number;
}

export type SourceValidationResult =
  | { valid: true; source: ValidatedSource }
  | { valid: false; sourceItemId: string; reason: ImportIssueReason };

export interface TagCandidate {
  id: string;
  kind: TagKind;
  name: string;
}

export interface ChannelDefaultTag {
  tagId: string;
  kind: TagKind;
  tagName: string;
}

export interface SuggestSourceTagsInput {
  title: string;
  description: string;
  channelDefaults: ChannelDefaultTag[];
  availableTags: TagCandidate[];
}

const clearTerms = [
  'routine',
  'flow',
  'mobility',
  'stretch',
  'yoga',
  'pilates',
  'workout',
  'practice',
  'sequence',
  'breathwork',
  'exercise',
];

const videoIdPattern = /^[A-Za-z0-9_-]{11}$/;
const deletedUploadStatuses = new Set(['deleted', 'failed', 'rejected']);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsWholeTerm(text: string, term: string): boolean {
  const trimmed = term.trim();
  if (!trimmed) {
    return false;
  }
  return new RegExp(`\\b${escapeRegExp(trimmed)}\\b`, 'i').test(text);
}

export function classifySourceText(source: SourceText): ImportClassification {
  const match = clearTerms.some(
    (term) => containsWholeTerm(source.title, term) || containsWholeTerm(source.description, term),
  );
  return match ? 'clear' : 'uncertain';
}

export function parseIso8601Duration(value: string): number | null {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(value);
  if (!match) {
    return null;
  }
  const [, hours, minutes, seconds] = match;
  if (hours === undefined && minutes === undefined && seconds === undefined) {
    return null;
  }
  return Number(hours ?? 0) * 3600 + Number(minutes ?? 0) * 60 + Number(seconds ?? 0);
}

export function validateSourceCandidate(
  candidate: SourceCandidate,
  allowlistedChannelId: string,
): SourceValidationResult {
  const videoId = candidate.videoId;
  if (!videoId) {
    return { valid: false, sourceItemId: candidate.playlistItemId, reason: 'missing_identity' };
  }
  if (!videoIdPattern.test(videoId)) {
    return { valid: false, sourceItemId: videoId, reason: 'invalid_metadata' };
  }

  const title = candidate.title ?? '';
  if (!title.trim()) {
    return { valid: false, sourceItemId: videoId, reason: 'missing_title' };
  }

  const durationSeconds =
    candidate.duration === undefined ? null : parseIso8601Duration(candidate.duration);
  if (durationSeconds === null) {
    return { valid: false, sourceItemId: videoId, reason: 'invalid_metadata' };
  }
  if (durationSeconds <= 0) {
    return { valid: false, sourceItemId: videoId, reason: 'non_positive_duration' };
  }

  if (candidate.liveBroadcastContent === 'live' || candidate.liveBroadcastContent === 'upcoming') {
    return { valid: false, sourceItemId: videoId, reason: 'live_or_upcoming' };
  }
  if (candidate.privacyStatus !== 'public') {
    return { valid: false, sourceItemId: videoId, reason: 'source_not_public' };
  }
  if (candidate.uploadStatus !== undefined && deletedUploadStatuses.has(candidate.uploadStatus)) {
    return { valid: false, sourceItemId: videoId, reason: 'source_deleted' };
  }
  if (candidate.embeddable === false) {
    return { valid: false, sourceItemId: videoId, reason: 'not_embeddable' };
  }
  const channelId = candidate.channelId;
  if (channelId === undefined || channelId !== allowlistedChannelId) {
    return { valid: false, sourceItemId: videoId, reason: 'identity_conflict' };
  }

  return {
    valid: true,
    source: {
      playlistItemId: candidate.playlistItemId,
      videoId,
      channelId,
      title,
      description: candidate.description ?? '',
      durationSeconds,
    },
  };
}

export function suggestSourceTags(input: SuggestSourceTagsInput): string[] {
  const selected = new Set<string>();
  const defaultKinds = new Set(input.channelDefaults.map((item) => item.kind));
  for (const item of input.channelDefaults) {
    selected.add(item.tagId);
  }

  const text = `${input.title}\n${input.description}`;
  const matchesByKind = new Map<TagKind, Set<string>>();
  for (const tag of input.availableTags) {
    if (defaultKinds.has(tag.kind) || !containsWholeTerm(text, tag.name)) {
      continue;
    }
    const matches = matchesByKind.get(tag.kind) ?? new Set<string>();
    matches.add(tag.id);
    matchesByKind.set(tag.kind, matches);
  }

  for (const matches of matchesByKind.values()) {
    if (matches.size === 1) {
      for (const tagId of matches) {
        selected.add(tagId);
      }
    }
  }

  return [...selected];
}
