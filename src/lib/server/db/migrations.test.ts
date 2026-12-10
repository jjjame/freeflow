import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { expectedRevisionFromModule, resolveMigrationsFolder } from './migrate';

const realDrizzleDirectory = fileURLToPath(new URL('../../../../drizzle', import.meta.url));
const shippedJournal = JSON.parse(
  readFileSync(new URL('../../../../drizzle/meta/_journal.json', import.meta.url), 'utf8'),
) as { entries: Array<{ when: number }> };
const appliedRevision = Math.max(...shippedJournal.entries.map((entry) => entry.when));
const originalWorkingDirectory = process.cwd();
const temporaryDirectories: string[] = [];

type Artifact = {
  artifactDirectory: string;
  workingDirectory: string;
  moduleUrl: string;
};

function createArtifact(): Artifact {
  const temporaryDirectory = mkdtempSync(join(tmpdir(), 'freeflow-migrations-'));
  temporaryDirectories.push(temporaryDirectory);
  const artifactDirectory = join(temporaryDirectory, 'artifact');
  const workingDirectory = join(temporaryDirectory, 'unrelated-working-directory');
  mkdirSync(artifactDirectory, { recursive: true });
  mkdirSync(workingDirectory, { recursive: true });
  process.chdir(workingDirectory);
  return {
    artifactDirectory,
    workingDirectory,
    moduleUrl: pathToFileURL(join(artifactDirectory, 'migrate-cli.js')).href,
  };
}

function copyDrizzle(artifactDirectory: string): string {
  const migrationsFolder = join(artifactDirectory, 'drizzle');
  cpSync(realDrizzleDirectory, migrationsFolder, { recursive: true });
  return migrationsFolder;
}

function copyDrizzleIntoWorkingDirectory(workingDirectory: string): void {
  cpSync(realDrizzleDirectory, join(workingDirectory, 'drizzle'), { recursive: true });
}

function writeJournal(migrationsFolder: string, revisions: number[]): void {
  const entries = revisions.map((when, idx) => ({
    idx,
    version: '7',
    when,
    tag: idx === 0 ? '0000_initial' : `000${idx}_later`,
    breakpoints: true,
  }));
  writeFileSync(
    join(migrationsFolder, 'meta', '_journal.json'),
    JSON.stringify({ version: '7', dialect: 'postgresql', entries }),
  );
}

afterEach(() => {
  process.chdir(originalWorkingDirectory);
  for (const temporaryDirectory of temporaryDirectories.splice(0)) {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

describe('module-relative migrations folder', () => {
  it('resolves the artifact copy instead of a working-directory copy', () => {
    const { artifactDirectory, workingDirectory, moduleUrl } = createArtifact();
    copyDrizzleIntoWorkingDirectory(workingDirectory);
    const migrationsFolder = copyDrizzle(artifactDirectory);

    expect(resolveMigrationsFolder(moduleUrl)).toBe(resolve(migrationsFolder));
  });

  it('reads the applied revision from the copied artifact journal', () => {
    const { artifactDirectory, moduleUrl } = createArtifact();
    copyDrizzle(artifactDirectory);

    expect(expectedRevisionFromModule(moduleUrl)).toBe(appliedRevision);
  });

  it('reads the greatest revision from the copied artifact journal', () => {
    const { artifactDirectory, moduleUrl } = createArtifact();
    const migrationsFolder = copyDrizzle(artifactDirectory);
    writeJournal(migrationsFolder, [1000, 2000]);

    expect(expectedRevisionFromModule(moduleUrl)).toBe(2000);
  });

  it('throws when the artifact has no drizzle folder', () => {
    const { artifactDirectory, moduleUrl } = createArtifact();
    const migrationsFolder = copyDrizzle(artifactDirectory);
    expect(resolveMigrationsFolder(moduleUrl)).toBe(resolve(migrationsFolder));

    rmSync(migrationsFolder, { recursive: true, force: true });

    expect(() => resolveMigrationsFolder(moduleUrl)).toThrow();
  });

  it('throws when the artifact journal is missing', () => {
    const { artifactDirectory, moduleUrl } = createArtifact();
    const migrationsFolder = copyDrizzle(artifactDirectory);
    expect(resolveMigrationsFolder(moduleUrl)).toBe(resolve(migrationsFolder));

    rmSync(join(migrationsFolder, 'meta', '_journal.json'));

    expect(() => resolveMigrationsFolder(moduleUrl)).toThrow();
  });

  it('throws when the expected revision cannot be read from the artifact', () => {
    const { artifactDirectory, moduleUrl } = createArtifact();
    const migrationsFolder = copyDrizzle(artifactDirectory);
    expect(expectedRevisionFromModule(moduleUrl)).toBe(appliedRevision);

    rmSync(join(migrationsFolder, 'meta', '_journal.json'));

    expect(() => expectedRevisionFromModule(moduleUrl)).toThrow();
  });
});
