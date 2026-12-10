import { drizzle } from 'drizzle-orm/node-postgres';
import { createAdminAccount, setAdminPassword } from '../admin';
import {
  REVIEW_SEED_CHANNELS,
  REVIEW_SEED_ROUTINE_TAGS,
  REVIEW_SEED_ROUTINES,
  REVIEW_SEED_TAGS,
  SEEDED_CHANNELS,
  SEEDED_ROUTINE_TAGS,
  SEEDED_ROUTINES,
  SEEDED_TAG_ALIASES,
  SEEDED_TAGS,
} from '../../catalog-fixture';
import { normalizeTagName } from '../../taxonomy';
import type { DatabaseSslMode } from '../config';
import { getSharedPool } from './pool';
import {
  channels,
  importIssues,
  importRuns,
  routineTags,
  routines,
  tagAliases,
  tags,
} from './schema';

const seededImportRuns = [
  {
    id: 'e0000000-0000-4000-8000-000000000001',
    status: 'completed',
    startedAt: new Date('2026-11-01T09:00:00.000Z'),
    finishedAt: new Date('2026-11-01T09:04:00.000Z'),
  },
  {
    id: 'e0000000-0000-4000-8000-000000000002',
    status: 'failed',
    startedAt: new Date('2026-11-02T09:00:00.000Z'),
    finishedAt: new Date('2026-11-02T09:03:00.000Z'),
  },
  {
    id: 'e0000000-0000-4000-8000-000000000003',
    status: 'skipped',
    startedAt: new Date('2026-11-03T09:00:00.000Z'),
    finishedAt: new Date('2026-11-03T09:00:01.000Z'),
  },
];

const seededImportIssues = [
  {
    id: 'f0000000-0000-4000-8000-000000000001',
    runId: 'e0000000-0000-4000-8000-000000000001',
    sourceItemId: 'synthetic-import-item-invalid-001',
    reasonCode: 'invalid_metadata',
    createdAt: new Date('2026-11-01T09:02:00.000Z'),
  },
  {
    id: 'f0000000-0000-4000-8000-000000000002',
    runId: 'e0000000-0000-4000-8000-000000000002',
    sourceItemId: 'synthetic-import-item-failed-001',
    reasonCode: 'request_failed',
    createdAt: new Date('2026-11-02T09:02:00.000Z'),
  },
];

export function assertSeedAllowed(): void {
  const nodeEnv = process.env.NODE_ENV;
  if (nodeEnv !== 'development' && nodeEnv !== 'test') {
    throw new Error('Refusing to seed: NODE_ENV must be development or test');
  }
}

const seededAdmins = [
  { email: 'admin@freeflow.test', password: 'freeflow-test-admin-password', disabled: false },
  {
    email: 'disabled@freeflow.test',
    password: 'freeflow-test-admin-password',
    disabled: true,
  },
  {
    email: 'request-admin@freeflow.test',
    password: 'freeflow-test-admin-password',
    disabled: false,
  },
];

async function seedAdmin(
  databaseUrl: string,
  databaseSsl: DatabaseSslMode,
  admin: (typeof seededAdmins)[number],
): Promise<void> {
  const pool = getSharedPool({ role: 'seed', databaseUrl, databaseSsl });
  const existing = await pool.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [
    admin.email,
  ]);
  let userId = existing.rows[0]?.id;
  if (userId) {
    await setAdminPassword(databaseUrl, admin.email, admin.password, databaseSsl);
  } else {
    const created = await createAdminAccount(
      databaseUrl,
      { email: admin.email, password: admin.password },
      databaseSsl,
    );
    userId = created.id;
  }
  await pool.query(
    `INSERT INTO admin_profiles (user_id, disabled, updated_at)
     VALUES ($1, $2, now())
     ON CONFLICT (user_id) DO UPDATE SET disabled = excluded.disabled, updated_at = now()`,
    [userId, admin.disabled],
  );
}

export async function seedCatalog(
  databaseUrl: string,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<void> {
  assertSeedAllowed();
  const pool = getSharedPool({ role: 'seed', databaseUrl, databaseSsl });
  const db = drizzle(pool);
  for (const channel of [...SEEDED_CHANNELS, ...REVIEW_SEED_CHANNELS]) {
    await db
      .insert(channels)
      .values({
        id: channel.id,
        youtubeChannelId: channel.youtubeChannelId,
        displayName: channel.displayName,
        enabled: channel.enabled ?? true,
      })
      .onConflictDoUpdate({
        target: channels.id,
        set: {
          youtubeChannelId: channel.youtubeChannelId,
          displayName: channel.displayName,
          enabled: channel.enabled ?? true,
        },
      });
  }
  for (const routine of [...SEEDED_ROUTINES, ...REVIEW_SEED_ROUTINES]) {
    const values = {
      id: routine.id,
      youtubeVideoId: routine.youtubeVideoId,
      channelId: routine.channelId,
      title: routine.title,
      durationSeconds: routine.durationSeconds,
      status: routine.status,
      sourceStatus: routine.sourceStatus,
      sourceTitle: routine.sourceTitle ?? '',
      sourceDescription: routine.sourceDescription ?? '',
      classification: routine.classification ?? 'uncertain',
      generalDaily: routine.generalDaily ?? false,
    };
    await db
      .insert(routines)
      .values(values)
      .onConflictDoUpdate({
        target: routines.id,
        set: {
          youtubeVideoId: values.youtubeVideoId,
          channelId: values.channelId,
          title: values.title,
          durationSeconds: values.durationSeconds,
          status: values.status,
          sourceStatus: values.sourceStatus,
          sourceTitle: values.sourceTitle,
          sourceDescription: values.sourceDescription,
          classification: values.classification,
          generalDaily: values.generalDaily,
        },
      });
  }
  for (const tag of [...SEEDED_TAGS, ...REVIEW_SEED_TAGS]) {
    const values = {
      id: tag.id,
      kind: tag.kind,
      name: tag.name,
      normalizedName: normalizeTagName(tag.name),
      slug: tag.slug,
      parentId: tag.parentId,
    };
    await db
      .insert(tags)
      .values(values)
      .onConflictDoUpdate({
        target: tags.id,
        set: {
          kind: values.kind,
          name: values.name,
          normalizedName: values.normalizedName,
          slug: values.slug,
          parentId: values.parentId,
        },
      });
  }
  for (const alias of SEEDED_TAG_ALIASES) {
    await db.insert(tagAliases).values(alias).onConflictDoNothing();
  }
  for (const routineTag of [...SEEDED_ROUTINE_TAGS, ...REVIEW_SEED_ROUTINE_TAGS]) {
    await db
      .insert(routineTags)
      .values({ routineId: routineTag.routineId, tagId: routineTag.tagId })
      .onConflictDoNothing();
  }
  for (const run of seededImportRuns) {
    await db
      .insert(importRuns)
      .values(run)
      .onConflictDoUpdate({
        target: importRuns.id,
        set: {
          status: run.status,
          startedAt: run.startedAt,
          finishedAt: run.finishedAt,
        },
      });
  }
  for (const issue of seededImportIssues) {
    await db
      .insert(importIssues)
      .values(issue)
      .onConflictDoUpdate({
        target: importIssues.id,
        set: {
          runId: issue.runId,
          sourceItemId: issue.sourceItemId,
          reasonCode: issue.reasonCode,
          createdAt: issue.createdAt,
        },
      });
  }
  for (const admin of seededAdmins) {
    await seedAdmin(databaseUrl, databaseSsl, admin);
  }
}
