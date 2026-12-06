import { listImportRuns } from '$lib/server/import-runs';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
  runs: await listImportRuns(locals.databaseUrl, locals.databaseSsl),
});
