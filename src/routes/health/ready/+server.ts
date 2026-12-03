import { json } from '@sveltejs/kit';
import { expectedBuildRevision } from '../../../lib/server/build-info';
import { checkMigrationReadiness } from '../../../lib/server/db/revision';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
  const result = await checkMigrationReadiness(
    locals.databaseUrl,
    expectedBuildRevision,
    locals.databaseSsl,
    'web',
  );
  return json(
    {
      status: result.ready ? 'ready' : 'not-ready',
      expectedRevision: result.expectedRevision,
      appliedRevision: result.appliedRevision,
    },
    { status: result.ready ? 200 : 503 },
  );
};
