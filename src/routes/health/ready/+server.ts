import { json } from '@sveltejs/kit';
import { createSentryClient } from '../../../lib/server/sentry';
import { expectedBuildRevision } from '../../../lib/server/build-info';
import { checkMigrationReadiness } from '../../../lib/server/db/revision';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
  const sentry = createSentryClient({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV ?? 'development',
    release: process.env.RAILWAY_GIT_COMMIT_SHA ?? '',
  });
  const result = await checkMigrationReadiness(
    locals.databaseUrl,
    expectedBuildRevision,
    locals.databaseSsl,
    'web',
  );
  if (!result.ready) {
    sentry.captureException(new Error('Readiness check failed'), {
      routeId: '/health/ready',
      method: 'GET',
      status: 503,
      requestId: locals.requestId,
      expectedRevision: result.expectedRevision,
      appliedRevision: result.appliedRevision,
    });
  }
  return json(
    {
      status: result.ready ? 'ready' : 'not-ready',
      expectedRevision: result.expectedRevision,
      appliedRevision: result.appliedRevision,
    },
    { status: result.ready ? 200 : 503 },
  );
};
