import type { TagKind } from './taxonomy';

export interface ChannelRecord {
  id: string;
  youtubeChannelId: string;
  youtubeHandle: string | null;
  displayName: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ChannelDefault {
  kind: TagKind;
  tagId: string;
  tagName: string;
}

export interface ChannelDefaultInput {
  kind: TagKind;
  tagId: string;
}

export interface ChannelWithDefaults extends ChannelRecord {
  defaults: ChannelDefault[];
  lastAuditAction?: string | null;
  lastAuditAt?: string | null;
}

export interface ChannelImportProfile {
  channel: ChannelRecord;
  defaults: ChannelDefault[];
}

export function normalizeYoutubeChannelId(value: string): string {
  return value.trim();
}

export function normalizeChannelDisplayName(value: string): string {
  return value.trim();
}

export function isValidYoutubeChannelId(value: string): boolean {
  return /^[A-Za-z0-9_-]{3,100}$/.test(value);
}
