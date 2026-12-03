import { drizzle } from 'drizzle-orm/node-postgres';
import {
  CHANNEL_ID,
  CHANNEL_YOUTUBE_ID,
  DRAFT_CHANNEL_ID,
  DRAFT_CHANNEL_YOUTUBE_ID,
  DRAFT_ROUTINE_CHANNEL,
  DRAFT_ROUTINE_DURATION_SECONDS,
  DRAFT_ROUTINE_ID,
  DRAFT_ROUTINE_TITLE,
  DRAFT_YOUTUBE_ID,
  PUBLISHED_ROUTINE_CHANNEL,
  PUBLISHED_ROUTINE_DURATION_SECONDS,
  PUBLISHED_ROUTINE_ID,
  PUBLISHED_ROUTINE_TITLE,
  PUBLISHED_YOUTUBE_ID,
} from '../../catalog-fixture';
import type { DatabaseSslMode } from '../config';
import { getSharedPool } from './pool';
import { channels, routines } from './schema';

const publishedChannel = {
  id: CHANNEL_ID,
  youtubeChannelId: CHANNEL_YOUTUBE_ID,
  displayName: PUBLISHED_ROUTINE_CHANNEL,
};

const draftChannel = {
  id: DRAFT_CHANNEL_ID,
  youtubeChannelId: DRAFT_CHANNEL_YOUTUBE_ID,
  displayName: DRAFT_ROUTINE_CHANNEL,
};

const publishedRoutine = {
  id: PUBLISHED_ROUTINE_ID,
  youtubeVideoId: PUBLISHED_YOUTUBE_ID,
  channelId: CHANNEL_ID,
  title: PUBLISHED_ROUTINE_TITLE,
  durationSeconds: PUBLISHED_ROUTINE_DURATION_SECONDS,
  status: 'published' as const,
  sourceStatus: 'available' as const,
};

const draftRoutine = {
  id: DRAFT_ROUTINE_ID,
  youtubeVideoId: DRAFT_YOUTUBE_ID,
  channelId: DRAFT_CHANNEL_ID,
  title: DRAFT_ROUTINE_TITLE,
  durationSeconds: DRAFT_ROUTINE_DURATION_SECONDS,
  status: 'draft' as const,
  sourceStatus: 'available' as const,
};

export function assertSeedAllowed(): void {
  const nodeEnv = process.env.NODE_ENV;
  if (nodeEnv !== undefined && nodeEnv !== 'development' && nodeEnv !== 'test') {
    throw new Error('Refusing to seed: NODE_ENV must be development or test');
  }
}

export async function seedCatalog(
  databaseUrl: string,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<void> {
  assertSeedAllowed();
  const pool = getSharedPool({ role: 'seed', databaseUrl, databaseSsl });
  const db = drizzle(pool);
  for (const channel of [publishedChannel, draftChannel]) {
    await db
      .insert(channels)
      .values(channel)
      .onConflictDoUpdate({
        target: channels.id,
        set: {
          youtubeChannelId: channel.youtubeChannelId,
          displayName: channel.displayName,
        },
      });
  }
  for (const routine of [publishedRoutine, draftRoutine]) {
    await db
      .insert(routines)
      .values(routine)
      .onConflictDoUpdate({
        target: routines.id,
        set: {
          youtubeVideoId: routine.youtubeVideoId,
          channelId: routine.channelId,
          title: routine.title,
          durationSeconds: routine.durationSeconds,
          status: routine.status,
          sourceStatus: routine.sourceStatus,
        },
      });
  }
}
