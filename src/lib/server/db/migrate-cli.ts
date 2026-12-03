import { loadConfig } from '../config';
import { createLogger } from '../logger';
import { expectedRevisionFromModule, resolveMigrationsFolder, runMigrations } from './migrate';

const config = loadConfig('migrate', process.env);
const logger = createLogger({ role: 'migrate', identifier: 'migrate' });
const migrationsFolder = resolveMigrationsFolder(import.meta.url);
const expectedRevision = expectedRevisionFromModule(import.meta.url);

logger.info('migration.started', { expectedRevision });
await runMigrations(config.databaseUrl, migrationsFolder, config.databaseSsl);
logger.info('migration.completed', { expectedRevision });
