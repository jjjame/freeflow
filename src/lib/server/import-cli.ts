import { loadConfig } from './config';
import { runSync } from './import';
import { createLogger } from './logger';
import { createSentryClient } from './sentry';
import { createYoutubeClient } from './youtube';

const logger = createLogger({ role: 'sync', identifier: 'youtube-sync' });
const sentry = createSentryClient({
  dsn: process.env.SENTRY_DSN,
  environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV ?? 'development',
  release: process.env.RAILWAY_GIT_COMMIT_SHA ?? '',
});

try {
  const config = loadConfig('sync', process.env);
  const apiKey = config.youtubeApiKey;
  const baseUrl = config.youtubeApiBaseUrl;
  if (!apiKey || !baseUrl) {
    throw new Error('YOUTUBE_API_KEY and YOUTUBE_API_BASE_URL are required for sync');
  }

  const client = createYoutubeClient({ apiKey, baseUrl, logger });
  const result = await runSync({
    databaseUrl: config.databaseUrl,
    databaseSsl: config.databaseSsl,
    client,
    logger,
    sentry,
  });
  logger.info('sync.finished', {
    status: result.status,
    runCount: result.runs.length,
    runIds: result.runs.map((run) => run.runId),
  });
  if (result.status === 'failed') {
    process.exitCode = 1;
  }
} catch (error) {
  logger.error('sync.failed', error);
  sentry.captureException(error, { job: 'sync', reason: 'unexpected_failure' });
  process.exitCode = 1;
  throw error;
} finally {
  await sentry.flush();
}
