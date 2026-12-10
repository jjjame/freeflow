export interface ChannelRecord {
  id: string;
  youtubeChannelId: string;
  youtubeHandle: string | null;
  displayName: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ChannelListItem extends ChannelRecord {
  lastAuditAction?: string | null;
  lastAuditAt?: string | null;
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
