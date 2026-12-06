import { listImportRuns } from '$lib/server/import-runs';
import { countSourceStatuses } from '$lib/server/source-check';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
  runs: await listImportRuns(locals.databaseUrl, locals.databaseSsl),
  sourceCounts: await countSourceStatuses(locals.databaseUrl, locals.databaseSsl),
});
