import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const migrateEntry = join(root, 'build', 'migrate.js');
const migrationsJournal = join(root, 'build', 'drizzle', 'meta', '_journal.json');
const vitePackage = join(root, 'node_modules', 'vite');

if (existsSync(migrateEntry) && existsSync(migrationsJournal)) {
  process.exit(0);
}

if (!existsSync(vitePackage)) {
  process.exit(0);
}

const result = spawnSync('npm', ['run', 'build:migrate'], { cwd: root, stdio: 'inherit' });
process.exit(result.status ?? 1);
