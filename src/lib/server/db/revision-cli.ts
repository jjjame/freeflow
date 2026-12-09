import { loadConfig } from '../config';
import { createLogger } from '../logger';
import { expectedRevisionFromModule } from './migrate';
import { checkMigrationReadiness } from './revision';

const config = loadConfig('revision', process.env);
const logger = createLogger({ role: 'jobs', identifier: 'revision' });
const expectedRevision = expectedRevisionFromModule(import.meta.url);
const result = await checkMigrationReadiness(
  config.databaseUrl,
  expectedRevision,
  config.databaseSsl,
);

console.log(`revision expected=${result.expectedRevision} applied=${result.appliedRevision}`);
logger.info('migration.revision.checked', {
  expectedRevision: result.expectedRevision,
  appliedRevision: result.appliedRevision,
  ready: result.ready,
});

if (!result.ready || result.appliedRevision !== result.expectedRevision) {
  process.exitCode = 1;
}
