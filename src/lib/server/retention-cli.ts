import { loadConfig } from './config';
import { closeSharedPools } from './db/pool';
import { createLogger } from './logger';
import { runRetentionPurge } from './retention';

const config = loadConfig('jobs', process.env);
const logger = createLogger({ role: 'jobs', identifier: 'retention' });

try {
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
  process.exitCode = 1;
} finally {
  await closeSharedPools();
}
