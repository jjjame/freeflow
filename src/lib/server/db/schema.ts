import { sql } from 'drizzle-orm';
import { check, index, integer, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const routineStatus = pgEnum('routine_status', ['draft', 'published', 'unpublished']);
export const sourceStatus = pgEnum('source_status', ['available', 'unavailable']);

export const channels = pgTable('channels', {
  id: uuid('id').defaultRandom().primaryKey(),
  youtubeChannelId: text('youtube_channel_id').notNull().unique(),
  displayName: text('display_name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const routines = pgTable(
  'routines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    youtubeVideoId: text('youtube_video_id').notNull().unique(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id),
    title: text('title').notNull(),
    durationSeconds: integer('duration_seconds').notNull(),
    status: routineStatus('status').notNull().default('draft'),
    sourceStatus: sourceStatus('source_status').notNull().default('available'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('routines_duration_positive', sql`duration_seconds > 0`),
    index('routines_public_discovery_idx').on(table.status, table.sourceStatus),
  ],
);
