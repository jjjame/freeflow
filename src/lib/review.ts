import type { SourceStatus } from './catalog';
import type { TagKind } from './taxonomy';

export type ReviewStatus = 'draft' | 'published' | 'unpublished';

export type PublicationIssue =
  | 'missing_source_identity'
  | 'missing_title'
  | 'missing_channel'
  | 'non_positive_duration';

export interface ReviewTag {
  id: string;
  kind: TagKind;
  name: string;
}

export interface ReviewRoutineSummary {
  id: string;
  title: string;
  status: ReviewStatus;
  version: number;
  youtubeVideoId: string;
  channelName: string;
  durationSeconds: number;
}

export interface ReviewRoutine extends ReviewRoutineSummary {
  sourceTitle: string;
  sourceDescription: string;
  sourceStatus: SourceStatus;
  channelId: string;
  channelYoutubeId: string;
  classification: 'clear' | 'uncertain';
  tags: ReviewTag[];
  publicationIssues: PublicationIssue[];
  lastAuditAction: string | null;
  lastAuditAt: string | null;
}

export interface PublicationCandidate {
  youtubeVideoId: string;
  title: string;
  channelName: string;
  channelYoutubeId: string;
  durationSeconds: number;
}

export type ReviewErrorCode = 'invalid' | 'not_found' | 'conflict' | 'validation';

export class ReviewError extends Error {
  readonly code: ReviewErrorCode;
  readonly issues: PublicationIssue[];

  constructor(code: ReviewErrorCode, issues: PublicationIssue[] = []) {
    super(code);
    this.name = 'ReviewError';
    this.code = code;
    this.issues = issues;
  }
}

export function findPublicationIssues(candidate: PublicationCandidate): PublicationIssue[] {
  void candidate;
  throw new Error('Not implemented');
}
