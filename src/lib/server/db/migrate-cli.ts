import { databaseUrlFromEnv } from './config';
import { expectedRevisionFromModule, resolveMigrationsFolder, runMigrations } from './migrate';

const migrationsFolder = resolveMigrationsFolder(import.meta.url);
expectedRevisionFromModule(import.meta.url);
await runMigrations(databaseUrlFromEnv(), migrationsFolder);
