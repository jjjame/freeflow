import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

export const routineStatus = pgEnum('routine_status', ['draft', 'published', 'unpublished']);
export const sourceStatus = pgEnum('source_status', ['available', 'unavailable']);
export const routineClassification = pgEnum('routine_classification', ['clear', 'uncertain']);
export const tagKind = pgEnum('tag_kind', [
  'body_focus',
  'discipline',
  'experience_level',
  'equipment',
]);

export const channels = pgTable('channels', {
  id: uuid('id').defaultRandom().primaryKey(),
  youtubeChannelId: text('youtube_channel_id').notNull().unique(),
  youtubeHandle: text('youtube_handle'),
  displayName: text('display_name').notNull(),
  enabled: boolean('enabled').notNull().default(true),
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
    sourceTitle: text('source_title').notNull().default(''),
    sourceDescription: text('source_description').notNull().default(''),
    durationSeconds: integer('duration_seconds').notNull(),
    status: routineStatus('status').notNull().default('draft'),
    sourceStatus: sourceStatus('source_status').notNull().default('available'),
    classification: routineClassification('classification').notNull().default('uncertain'),
    generalDaily: boolean('general_daily').notNull().default(false),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('routines_duration_positive', sql`status <> 'published' OR duration_seconds > 0`),
    index('routines_public_discovery_idx').on(table.status, table.sourceStatus),
    index('routines_channel_id_idx').on(table.channelId),
  ],
);

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable('sessions', {
  id: text('id').primaryKey(),
  token: text('token').notNull().unique(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
});

export const accounts = pgTable(
  'accounts',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('accounts_provider_id_account_id_unique').on(table.providerId, table.accountId),
  ],
);

export const verifications = pgTable('verifications', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const adminProfiles = pgTable('admin_profiles', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  disabled: boolean('disabled').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const auditEvents = pgTable(
  'audit_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorUserId: text('actor_user_id').references(() => users.id),
    action: text('action').notNull(),
    entity: text('entity'),
    metadata: jsonb('metadata').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('audit_events_created_at_idx').on(table.createdAt),
    index('audit_events_actor_user_id_idx').on(table.actorUserId),
  ],
);

export const loginFailures = pgTable('login_failures', {
  throttleKey: text('throttle_key').primaryKey(),
  failureCount: integer('failure_count').notNull(),
  windowStartedAt: timestamp('window_started_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tags = pgTable(
  'tags',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    kind: tagKind('kind').notNull(),
    name: text('name').notNull(),
    normalizedName: text('normalized_name').notNull().default(''),
    slug: text('slug').notNull(),
    parentId: uuid('parent_id').references((): AnyPgColumn => tags.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('tags_kind_normalized_name_unique').on(table.kind, table.normalizedName),
    unique('tags_kind_slug_unique').on(table.kind, table.slug),
    unique('tags_id_kind_unique').on(table.id, table.kind),
    check('tags_parent_kind_check', sql`parent_id is null or kind = 'body_focus'`),
    index('tags_parent_id_idx').on(table.parentId),
  ],
);

export const tagAliases = pgTable(
  'tag_aliases',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tagId: uuid('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
    alias: text('alias').notNull(),
    normalizedAlias: text('normalized_alias').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('tag_aliases_tag_id_normalized_alias_unique').on(table.tagId, table.normalizedAlias),
    index('tag_aliases_normalized_alias_idx').on(table.normalizedAlias),
  ],
);

export const channelDefaultTags = pgTable(
  'channel_default_tags',
  {
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    tagId: uuid('tag_id').notNull(),
    kind: tagKind('kind').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.channelId, table.tagId] }),
    foreignKey({
      name: 'channel_default_tags_tag_id_kind_fk',
      columns: [table.tagId, table.kind],
      foreignColumns: [tags.id, tags.kind],
    }).onDelete('restrict'),
    index('channel_default_tags_tag_id_idx').on(table.tagId),
  ],
);

export const importRuns = pgTable(
  'import_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    status: text('status').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    channelId: uuid('channel_id').references(() => channels.id, { onDelete: 'cascade' }),
  },
  (table) => [index('import_runs_channel_id_started_at_idx').on(table.channelId, table.startedAt)],
);

export const importIssues = pgTable('import_issues', {
  id: uuid('id').defaultRandom().primaryKey(),
  runId: uuid('run_id')
    .notNull()
    .references(() => importRuns.id, { onDelete: 'cascade' }),
  sourceItemId: text('source_item_id').notNull(),
  reasonCode: text('reason_code').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const routineTags = pgTable(
  'routine_tags',
  {
    routineId: uuid('routine_id')
      .notNull()
      .references(() => routines.id, { onDelete: 'cascade' }),
    tagId: uuid('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'restrict' }),
  },
  (table) => [
    primaryKey({ columns: [table.routineId, table.tagId] }),
    index('routine_tags_tag_id_idx').on(table.tagId),
  ],
);

export const routineTagProposals = pgTable(
  'routine_tag_proposals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    routineId: uuid('routine_id')
      .notNull()
      .references(() => routines.id, { onDelete: 'cascade' }),
    tagId: uuid('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
    origin: text('origin').notNull(),
    status: text('status').notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    appliedAt: timestamp('applied_at', { withTimezone: true }),
    appliedByUserId: text('applied_by_user_id').references(() => users.id),
  },
  (table) => [
    unique('routine_tag_proposals_routine_id_tag_id_unique').on(table.routineId, table.tagId),
    index('routine_tag_proposals_routine_id_status_idx').on(table.routineId, table.status),
    check('routine_tag_proposals_origin_check', sql`origin in ('backfill', 'suggest')`),
    check('routine_tag_proposals_status_check', sql`status in ('pending', 'applied', 'dismissed')`),
  ],
);
