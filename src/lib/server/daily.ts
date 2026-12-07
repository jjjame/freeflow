import type { DailyResult } from '../daily';
import type { VisitorPreferences } from '../local-data';
import type { DatabaseSslMode } from './config';

export async function selectDailyRoutine(
  databaseUrl: string,
  input: { preferences: VisitorPreferences; date: string; currentRoutineId?: string | null },
  databaseSsl?: DatabaseSslMode,
): Promise<DailyResult> {
  void databaseUrl;
  void input;
  void databaseSsl;
  throw new Error('selectDailyRoutine not implemented');
}
