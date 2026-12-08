import { loadConfig } from '../config';
import { createLogger } from '../logger';
import { createSentryClient } from '../sentry';
import { expectedRevisionFromModule, resolveMigrationsFolder, runMigrations } from './migrate';

const logger = createLogger({ role: 'migrate', identifier: 'migrate' });
const sentry = createSentryClient({
  dsn: process.env.SENTRY_DSN,
  environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV ?? 'development',
  release: process.env.RAILWAY_GIT_COMMIT_SHA ?? '',
});

try {
  const config = loadConfig('migrate', process.env);
  const migrationsFolder = resolveMigrationsFolder(import.meta.url);
  const expectedRevision = expectedRevisionFromModule(import.meta.url);

  logger.info('migration.started', { expectedRevision });
  await runMigrations(config.databaseUrl, migrationsFolder, config.databaseSsl);
  logger.info('migration.completed', { expectedRevision });
} catch (error) {
  sentry.captureException(error, { job: 'migration', reason: 'migration_failed' });
  throw error;
} finally {
  await sentry.flush();
}
