import { loadConfig } from './config';
import { runSync } from './import';
import { createLogger } from './logger';
import { createYoutubeClient } from './youtube';

const config = loadConfig('sync', process.env);
const logger = createLogger({ role: 'sync', identifier: 'youtube-sync' });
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
});
logger.info('sync.finished', { runId: result.runId, status: result.status });
if (result.status === 'failed') {
  process.exitCode = 1;
}
