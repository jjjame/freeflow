import { databaseUrlFromEnv } from './config';
import { seedCatalog } from './seed';

await seedCatalog(databaseUrlFromEnv());
