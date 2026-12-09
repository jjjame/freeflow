import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const source = join(root, 'drizzle');
const destination = join(root, 'build', 'drizzle');

rmSync(destination, { recursive: true, force: true });
mkdirSync(join(root, 'build'), { recursive: true });
cpSync(source, destination, { recursive: true });
