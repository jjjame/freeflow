import { listImportRuns } from '$lib/server/import-runs';
import { createLogger } from '$lib/server/logger';
import { countSourceStatuses } from '$lib/server/source-check';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  const logger = createLogger({ role: 'web', identifier: locals.requestId });
  return {
    runs: await listImportRuns(locals.databaseUrl, locals.databaseSsl),
    sourceCounts: await countSourceStatuses(locals.databaseUrl, locals.databaseSsl, logger),
  };
};
