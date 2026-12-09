import { loadConfig } from './config';
import { closeSharedPools } from './db/pool';
import { createLogger } from './logger';
import { runRetentionPurge } from './retention';
import { createSentryClient } from './sentry';

const logger = createLogger({ role: 'jobs', identifier: 'retention' });
const sentry = createSentryClient({
  dsn: process.env.SENTRY_DSN,
  environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV ?? 'development',
  release: process.env.RAILWAY_GIT_COMMIT_SHA ?? '',
});

try {
  const config = loadConfig('jobs', process.env);
  const result = await runRetentionPurge(
    config.databaseUrl,
    { now: new Date(), actorUserId: null, trigger: 'scheduled' },
    config.databaseSsl,
  );
  logger.info('retention.purge.completed', {
    deleted: result.deleted,
    boundaryRetained: result.boundaryRetained,
    newer: result.newer,
    anonymisedAdmins: result.anonymisedAdmins,
    activeAdmins: result.activeAdmins,
  });
} catch (error) {
  logger.error('retention.purge.failed', error);
  sentry.captureException(error, { job: 'retention', reason: 'purge_failed' });
  process.exitCode = 1;
} finally {
  await closeSharedPools();
  await sentry.flush();
}
