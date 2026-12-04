import type { TagKind } from './taxonomy';

export interface ChannelRecord {
  id: string;
  youtubeChannelId: string;
  displayName: string;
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
}

export interface ChannelImportProfile {
  channel: ChannelRecord;
  defaults: ChannelDefault[];
}

export function normalizeYoutubeChannelId(value: string): string {
  throw new Error('not implemented');
}

export function normalizeChannelDisplayName(value: string): string {
  throw new Error('not implemented');
}

export function isValidYoutubeChannelId(value: string): boolean {
  throw new Error('not implemented');
}
