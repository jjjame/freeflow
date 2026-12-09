import { loadConfig } from '../config';
import { createLogger } from '../logger';
import { assertSeedAllowed, seedCatalog } from './seed';

assertSeedAllowed();
const config = loadConfig('seed', process.env);
const logger = createLogger({ role: 'seed', identifier: 'seed' });

await seedCatalog(config.databaseUrl, config.databaseSsl);
logger.info('seed.completed');
