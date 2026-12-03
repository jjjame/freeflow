import { databaseUrlFromEnv } from './config';
import { expectedRevisionFromModule } from './migrate';
import { checkMigrationReadiness } from './revision';

const expectedRevision = expectedRevisionFromModule(import.meta.url);
const result = await checkMigrationReadiness(databaseUrlFromEnv(), expectedRevision);

console.log(`revision expected=${result.expectedRevision} applied=${result.appliedRevision}`);

if (!result.ready || result.appliedRevision !== result.expectedRevision) {
  process.exitCode = 1;
}
