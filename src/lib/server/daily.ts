import { canonicalPreferences, preferencesKey, type DailyResult, type DailyStatus } from '../daily';
import { resolveDurationRanges } from '../duration-ranges';
import type { CatalogRoutineDetail, RoutineTag } from '../catalog';
import type { VisitorPreferences } from '../local-data';
import type { TagKind } from '../taxonomy';
import { CatalogUnavailableError } from './catalog';
import type { DatabaseSslMode } from './config';
import { getSharedPool } from './db/pool';

interface CandidateRow {
  id: string;
}

interface RoutineRow {
  id: string;
  title: string;
  channel: string;
  duration_seconds: number;
  source_status: string;
  youtube_video_id: string;
}

interface TagRow {
  id: string;
  kind: TagKind;
  name: string;
  slug: string;
}

const PREFERENCE_FIELDS = [
  'body',
  'discipline',
  'level',
  'equipment',
  'duration',
  'channel',
] as const;

function emptyPreferences(preferences: VisitorPreferences): boolean {
  return PREFERENCE_FIELDS.every((field) => preferences[field].length === 0);
}

function stableHash(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function resultFor(
  status: DailyStatus,
  date: string,
  preferences: VisitorPreferences,
  key: string,
  routine: CatalogRoutineDetail | null,
): DailyResult {
  return { status, date, preferences, preferencesKey: key, routine };
}

export async function selectDailyRoutine(
  databaseUrl: string,
  input: { preferences: VisitorPreferences; date: string; currentRoutineId?: string | null },
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<DailyResult> {
  const preferences = canonicalPreferences(input.preferences);
  const key = preferencesKey(preferences);
  const unfiltered = emptyPreferences(preferences);
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  try {
    const conditions: string[] = ["r.status = 'published'", "r.source_status = 'available'"];
    const values: unknown[] = [];

    if (unfiltered) {
      conditions.push('r.general_daily = true');
    } else {
      const tagConditions: [TagKind, string[]][] = [
        ['discipline', preferences.discipline],
        ['experience_level', preferences.level],
        ['equipment', preferences.equipment],
      ];
      if (preferences.body.length > 0) {
        const bodyRows = await pool.query<{ id: string }>(
          `WITH RECURSIVE selected_body_tags AS (
             SELECT id FROM tags
              WHERE kind = 'body_focus' AND slug = ANY($1::text[])
             UNION
             SELECT child.id FROM tags child
             JOIN selected_body_tags parent ON child.parent_id = parent.id
              WHERE child.kind = 'body_focus'
           )
           SELECT id FROM selected_body_tags`,
          [preferences.body],
        );
        const bodyTagIds = bodyRows.rows.map((row) => row.id);
        if (bodyTagIds.length === 0) {
          return resultFor('no_match', input.date, preferences, key, null);
        }
        values.push(bodyTagIds);
        conditions.push(
          `EXISTS (SELECT 1 FROM routine_tags rt WHERE rt.routine_id = r.id AND rt.tag_id = ANY($${values.length}::uuid[]))`,
        );
      }
      for (const [kind, slugs] of tagConditions) {
        if (slugs.length === 0) {
          continue;
        }
        const tagRows = await pool.query<{ id: string }>(
          'SELECT id FROM tags WHERE kind::text = $1 AND slug = ANY($2::text[])',
          [kind, slugs],
        );
        const tagIds = tagRows.rows.map((row) => row.id);
        if (tagIds.length === 0) {
          return resultFor('no_match', input.date, preferences, key, null);
        }
        values.push(tagIds);
        conditions.push(
          `EXISTS (SELECT 1 FROM routine_tags rt WHERE rt.routine_id = r.id AND rt.tag_id = ANY($${values.length}::uuid[]))`,
        );
      }
      if (preferences.channel.length > 0) {
        const channelRows = await pool.query<{ id: string }>(
          'SELECT id::text AS id FROM channels WHERE id::text = ANY($1::text[])',
          [preferences.channel],
        );
        const channelIds = channelRows.rows.map((row) => row.id);
        if (channelIds.length === 0) {
          return resultFor('no_match', input.date, preferences, key, null);
        }
        values.push(channelIds);
        conditions.push(`r.channel_id::text = ANY($${values.length}::text[])`);
      }
      if (preferences.duration.length > 0) {
        const ranges = resolveDurationRanges(preferences.duration);
        if (ranges.length === 0) {
          return resultFor('no_match', input.date, preferences, key, null);
        }
        const durationConditions = ranges.map((range) => {
          values.push(range.lowerSeconds);
          const lowerIndex = values.length;
          if (range.upperSeconds === null) {
            return `r.duration_seconds >= $${lowerIndex}`;
          }
          values.push(range.upperSeconds);
          return `(r.duration_seconds >= $${lowerIndex} AND r.duration_seconds < $${values.length})`;
        });
        conditions.push(`(${durationConditions.join(' OR ')})`);
      }
    }

    const candidateRows = await pool.query<CandidateRow>(
      `SELECT r.id FROM routines r WHERE ${conditions.join(' AND ')} ORDER BY r.id`,
      values,
    );
    const candidateIds = candidateRows.rows.map((row) => row.id);
    if (candidateIds.length === 0) {
      return resultFor(unfiltered ? 'pool_empty' : 'no_match', input.date, preferences, key, null);
    }

    const currentId = input.currentRoutineId ?? null;
    const selectedId =
      currentId !== null && candidateIds.includes(currentId)
        ? currentId
        : candidateIds[stableHash(`${input.date}|${key}`) % candidateIds.length];

    const routineRows = await pool.query<RoutineRow>(
      `SELECT r.id, r.title, c.display_name AS channel, r.duration_seconds,
              r.source_status, r.youtube_video_id
         FROM routines r
         JOIN channels c ON c.id = r.channel_id
        WHERE r.id = $1`,
      [selectedId],
    );
    const routine = routineRows.rows[0];
    if (!routine) {
      throw new CatalogUnavailableError();
    }
    const tagRows = await pool.query<TagRow>(
      `SELECT t.id, t.kind, t.name, t.slug
         FROM routine_tags rt
         JOIN tags t ON t.id = rt.tag_id
        WHERE rt.routine_id = $1
        ORDER BY t.kind, lower(t.name), t.id`,
      [selectedId],
    );
    const tags: RoutineTag[] = tagRows.rows.map((tag) => ({
      id: tag.id,
      kind: tag.kind,
      name: tag.name,
      slug: tag.slug,
    }));
    const detail: CatalogRoutineDetail = {
      id: routine.id,
      title: routine.title,
      channel: routine.channel,
      durationSeconds: routine.duration_seconds,
      sourceStatus: routine.source_status as CatalogRoutineDetail['sourceStatus'],
      youtubeVideoId: routine.youtube_video_id,
      tags,
    };
    return resultFor('selected', input.date, preferences, key, detail);
  } catch (error) {
    if (error instanceof CatalogUnavailableError) {
      throw error;
    }
    throw new CatalogUnavailableError();
  }
}
