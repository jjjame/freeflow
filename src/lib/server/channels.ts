import type { DatabaseSslMode } from './config';
import type {
  ChannelDefaultInput,
  ChannelImportProfile,
  ChannelWithDefaults,
} from '../channels';

export interface RegisterChannelInput {
  youtubeChannelId: string;
  displayName: string;
  defaults: ChannelDefaultInput[];
  actorUserId: string;
}

export interface UpdateChannelDefaultsInput {
  channelId: string;
  defaults: ChannelDefaultInput[];
  actorUserId: string;
}

export type ChannelErrorCode = 'invalid' | 'duplicate' | 'not_found';

export class ChannelError extends Error {
  readonly code: ChannelErrorCode;

  constructor(code: ChannelErrorCode) {
    super(code);
    this.name = 'ChannelError';
    this.code = code;
  }
}

export async function listChannels(
  databaseUrl: string,
  databaseSsl?: DatabaseSslMode,
): Promise<ChannelWithDefaults[]> {
  throw new Error('not implemented');
}

export async function registerChannel(
  databaseUrl: string,
  input: RegisterChannelInput,
  databaseSsl?: DatabaseSslMode,
): Promise<ChannelWithDefaults> {
  throw new Error('not implemented');
}

export async function updateChannelDefaults(
  databaseUrl: string,
  input: UpdateChannelDefaultsInput,
  databaseSsl?: DatabaseSslMode,
): Promise<ChannelWithDefaults> {
  throw new Error('not implemented');
}

export async function getChannelImportProfile(
  databaseUrl: string,
  youtubeChannelId: string,
  databaseSsl?: DatabaseSslMode,
): Promise<ChannelImportProfile | null> {
  throw new Error('not implemented');
}
