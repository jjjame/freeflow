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
  SEEDED_TAGS,
} from '../../catalog-fixture';
import { normalizeTagName } from '../../taxonomy';
import type { DatabaseSslMode } from '../config';
import { getSharedPool } from './pool';
import { channels, routineTags, routines, tags } from './schema';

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
      })
      .onConflictDoUpdate({
        target: channels.id,
        set: {
          youtubeChannelId: channel.youtubeChannelId,
          displayName: channel.displayName,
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
  for (const routineTag of [...SEEDED_ROUTINE_TAGS, ...REVIEW_SEED_ROUTINE_TAGS]) {
    await db
      .insert(routineTags)
      .values({ routineId: routineTag.routineId, tagId: routineTag.tagId })
      .onConflictDoNothing();
  }
  for (const admin of seededAdmins) {
    await seedAdmin(databaseUrl, databaseSsl, admin);
  }
}
