import { databaseUrlFromEnv } from './config';
import { runMigrations } from './migrate';

await runMigrations(databaseUrlFromEnv());
