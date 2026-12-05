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

export function classifySourceText(source: SourceText): ImportClassification {
  void source;
  throw new Error('not implemented');
}

export function parseIso8601Duration(value: string): number | null {
  void value;
  throw new Error('not implemented');
}

export function validateSourceCandidate(
  candidate: SourceCandidate,
  allowlistedChannelId: string,
): SourceValidationResult {
  void candidate;
  void allowlistedChannelId;
  throw new Error('not implemented');
}

export function suggestSourceTags(input: SuggestSourceTagsInput): string[] {
  void input;
  throw new Error('not implemented');
}
