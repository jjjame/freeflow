import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { GET as healthLive } from '../routes/health/live/+server';

const appliedRevision = 1735689600000;

type PackageManifest = {
  engines?: { node?: string };
  scripts?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

type Lockfile = {
  packages?: Record<string, { version?: string; devDependencies?: Record<string, string> }>;
};

type SnapshotIndex = {
  name?: string;
  columns?: Array<string | { expression?: string }>;
  isUnique?: boolean;
};

type SnapshotCheckConstraint = {
  name?: string;
  value?: string;
};

type SnapshotTable = {
  name?: string;
  columns?: Record<string, unknown>;
  indexes?: Record<string, SnapshotIndex>;
  checkConstraints?: Record<string, SnapshotCheckConstraint>;
};

type SnapshotEnum = {
  name?: string;
  values?: string[];
};

type Snapshot = {
  version?: string;
  dialect?: string;
  tables?: Record<string, SnapshotTable>;
  enums?: Record<string, SnapshotEnum>;
};

type JournalEntry = {
  idx?: number;
  version?: string;
  when?: number;
  tag?: string;
  breakpoints?: boolean;
};

type Journal = {
  entries?: JournalEntry[];
};

function repositoryPath(relativePath: string): string {
  return fileURLToPath(new URL(relativePath, import.meta.url));
}

function readRequiredFile(relativePath: string): string {
  const path = repositoryPath(relativePath);
  expect(existsSync(path), `${relativePath} should exist`).toBe(true);
  return readFileSync(path, 'utf8');
}

function readOptionalFile(relativePath: string): string {
  const path = repositoryPath(relativePath);
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
}

function readRequiredJson<T>(relativePath: string): T {
  return JSON.parse(readRequiredFile(relativePath)) as T;
}

function workflowJob(workflow: string, jobName: string): string {
  const lines = workflow.split('\n');
  const start = lines.findIndex((line) => line.trimEnd() === `  ${jobName}:`);
  if (start === -1) {
    return '';
  }
  const block: string[] = [];
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (/^ {2}[A-Za-z0-9_-]+:\s*$/.test(line)) {
      break;
    }
    block.push(line);
  }
  return block.join('\n');
}

function workflowTriggers(workflow: string): string {
  const lines = workflow.split('\n');
  const start = lines.findIndex((line) => line.trimEnd() === 'on:');
  if (start === -1) {
    return '';
  }
  const block: string[] = [];
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.length > 0 && !line.startsWith(' ')) {
      break;
    }
    block.push(line);
  }
  return block.join('\n');
}

function pushIncludesMain(triggers: string): boolean {
  const lines = triggers.split('\n');
  const start = lines.findIndex((line) => line.trimEnd() === '  push:');
  if (start === -1) {
    return false;
  }
  const childLines: string[] = [];
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trim() === '') {
      continue;
    }
    const indentation = line.length - line.trimStart().length;
    if (indentation <= 2) {
      break;
    }
    childLines.push(line);
  }
  if (childLines.length === 0) {
    return true;
  }
  const branchesStart = childLines.findIndex((line) => line.trimStart().startsWith('branches:'));
  if (branchesStart === -1) {
    return true;
  }
  return childLines.slice(branchesStart).some((line) => /\bmain\b/.test(line));
}

function expectOrdered(text: string, tokens: string[]): void {
  let previousIndex = -1;
  for (const token of tokens) {
    const index = text.indexOf(token, previousIndex + 1);
    expect(index, `${token} should appear after the previous production step`).toBeGreaterThan(
      previousIndex,
    );
    previousIndex = index;
  }
}

function snapshotEntry<T extends { name?: string }>(
  entries: Record<string, T> | undefined,
  name: string,
): T | undefined {
  if (!entries) {
    return undefined;
  }
  return Object.entries(entries).find(
    ([key, value]) => key === name || key.endsWith(`.${name}`) || value.name === name,
  )?.[1];
}

function snapshotIndexColumns(index: SnapshotIndex | undefined): string[] {
  return (index?.columns ?? []).map((column) =>
    typeof column === 'string' ? column : (column.expression ?? ''),
  );
}

describe('Node runtime pin', () => {
  it('pins Node 24 in both version files', () => {
    expect(readRequiredFile('../../.nvmrc').trim()).toBe('24');
    expect(readRequiredFile('../../.node-version').trim()).toBe('24');
  });

  it('declares the Node 24 engine range, 24.x types and a matching lockfile', () => {
    const packageManifest = readRequiredJson<PackageManifest>('../../package.json');
    const lockfile = readRequiredJson<Lockfile>('../../package-lock.json');

    expect(packageManifest.engines?.node).toBe('>=24 <25');
    expect(packageManifest.devDependencies?.['@types/node']).toMatch(/^24\.\d+\.\d+$/);
    expect(lockfile.packages?.['node_modules/@types/node']?.version).toMatch(/^24\.\d+\.\d+$/);
    expect(lockfile.packages?.['']?.devDependencies?.['@types/node']).toBe(
      packageManifest.devDependencies?.['@types/node'],
    );
  });

  it('makes CI read the committed Node pin file', () => {
    const workflow = readRequiredFile('../../.github/workflows/ci.yml');

    expect(workflow).toMatch(/node-version-file:\s*['"]?\.nvmrc['"]?/);
  });

  it('records the Railway Node 24 deployment pin in the deployment notes', () => {
    const deploymentNotes = [
      '../../README.md',
      '../../docs/deployment.md',
      '../../docs/freeflow-v1/deployment.md',
      '../../docs/freeflow-v1/operations.md',
    ]
      .map(readOptionalFile)
      .join('\n');

    expect(deploymentNotes).toMatch(/Railway/);
    expect(deploymentNotes).toMatch(/Node(?:\.js)? 24|NIXPACKS_NODE_VERSION=24/);
  });
});

describe('Drizzle migration metadata', () => {
  it('commits a version 7 PostgreSQL snapshot describing the applied tables and enums', () => {
    const snapshot = readRequiredJson<Snapshot>('../../drizzle/meta/0000_snapshot.json');
    const channels = snapshotEntry(snapshot.tables, 'channels');
    const routines = snapshotEntry(snapshot.tables, 'routines');
    const routineStatus = snapshotEntry(snapshot.enums, 'routine_status');
    const sourceStatus = snapshotEntry(snapshot.enums, 'source_status');
    const durationConstraint = snapshotEntry(
      routines?.checkConstraints,
      'routines_duration_positive',
    );
    const discoveryIndex = snapshotEntry(routines?.indexes, 'routines_public_discovery_idx');

    expect(snapshot.version).toBe('7');
    expect(snapshot.dialect).toBe('postgresql');
    expect(channels).toBeDefined();
    expect(routines).toBeDefined();
    expect(Object.keys(channels?.columns ?? {})).toEqual(
      expect.arrayContaining([
        'id',
        'youtube_channel_id',
        'display_name',
        'created_at',
        'updated_at',
      ]),
    );
    expect(Object.keys(routines?.columns ?? {})).toEqual(
      expect.arrayContaining([
        'id',
        'youtube_video_id',
        'channel_id',
        'title',
        'duration_seconds',
        'status',
        'source_status',
      ]),
    );
    expect(routineStatus?.values).toEqual(['draft', 'published', 'unpublished']);
    expect(sourceStatus?.values).toEqual(['available', 'unavailable']);
    expect(durationConstraint?.value).toContain('duration_seconds > 0');
    expect(discoveryIndex).toBeDefined();
    expect(snapshotIndexColumns(discoveryIndex)).toEqual(['status', 'source_status']);
    expect(discoveryIndex?.isUnique).toBe(false);
  });

  it('keeps the applied 0000_initial SQL migration and journal entry unchanged', () => {
    const journal = readRequiredJson<Journal>('../../drizzle/meta/_journal.json');
    const initialEntry = journal.entries?.find((entry) => entry.tag === '0000_initial');
    const sql = readRequiredFile('../../drizzle/0000_initial.sql');

    expect(initialEntry).toEqual({
      idx: 0,
      version: '7',
      when: appliedRevision,
      tag: '0000_initial',
      breakpoints: true,
    });
    expect(sql).toContain('CREATE TABLE channels');
    expect(sql).toContain('CREATE TABLE routines');
    expect(sql).toContain(
      "CREATE TYPE routine_status AS ENUM ('draft', 'published', 'unpublished')",
    );
    expect(sql).toContain("CREATE TYPE source_status AS ENUM ('available', 'unavailable')");
    expect(sql).toContain('CONSTRAINT routines_duration_positive CHECK (duration_seconds > 0)');
  });
});

describe('production artifact scripts', () => {
  it('runs db:migrate through the compiled artifact without development tools', () => {
    const packageManifest = readRequiredJson<PackageManifest>('../../package.json');
    const migrateScript = packageManifest.scripts?.['db:migrate'];

    expect(migrateScript).toBeDefined();
    expect(migrateScript).not.toMatch(/\b(tsx|vite|drizzle-kit|ts-node)\b/);
    expect(migrateScript).toMatch(/\bnode\b/);
    expect(migrateScript).toMatch(/\bbuild\//);
  });

  it('builds the migration artifact as part of the production build', () => {
    const packageManifest = readRequiredJson<PackageManifest>('../../package.json');
    const buildScript = packageManifest.scripts?.build;
    const migrationBuildScript = [buildScript, packageManifest.scripts?.['postbuild']]
      .filter((script) => script !== undefined)
      .join(' && ');

    expect(buildScript).toBeDefined();
    expect(buildScript).toMatch(/^vite build\b/);
    expect(migrationBuildScript).toMatch(/&&/);
    expect(migrationBuildScript).toMatch(/migrat|drizzle|artifact/i);
  });

  it('prepares the migration artifact during a full dependency install', () => {
    const packageManifest = readRequiredJson<PackageManifest>('../../package.json');
    const prepareScript = packageManifest.scripts?.prepare;
    const migrateBuildScript = packageManifest.scripts?.['build:migrate'];

    expect(prepareScript).toBeDefined();
    expect(prepareScript).toMatch(/migrat|artifact/i);
    expect(migrateBuildScript).toBeDefined();
  });
});

describe('production smoke workflow', () => {
  it('runs on pull requests and pushes that include main', () => {
    const workflow = readRequiredFile('../../.github/workflows/ci.yml');
    const triggers = workflowTriggers(workflow);

    expect(triggers).toMatch(/pull_request:/);
    expect(pushIncludesMain(triggers)).toBe(true);
  });

  it('defines the production-smoke job with the full production path in order', () => {
    const workflow = readRequiredFile('../../.github/workflows/ci.yml');
    const job = workflowJob(workflow, 'production-smoke');

    expect(job).not.toBe('');
    expect(job).toMatch(/node-version-file:\s*['"]?\.nvmrc['"]?/);
    expectOrdered(job, [
      'npm ci',
      'npm run build',
      'npm ci --omit=dev',
      'npm run db:migrate',
      'npm run start',
      '/health/live',
    ]);
    expect(job).toMatch(/\b200\b|--fail\b|curl\s+-[a-zA-Z]*f/);
    expect(job).toMatch(/revision/i);
    expect(job).toMatch(/expected/i);
    expect(job).toMatch(/applied/i);
  });
});

describe('liveness route', () => {
  it('keeps returning 200 with the body ok', async () => {
    const handler = healthLive as unknown as () => Response | Promise<Response>;
    const response = await handler();

    expect(response.status).toBe(200);
    expect(await response.text()).toBe('ok');
  });
});
