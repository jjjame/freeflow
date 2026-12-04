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

type DockerfileStage = {
  base: string;
  name: string;
  body: string;
};

type CopyInstruction = {
  from?: string;
  sources: string[];
  destination: string;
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

function dockerfileInstructions(dockerfile: string): string[] {
  const instructions: string[] = [];
  let pending = '';
  for (const rawLine of dockerfile.split('\n')) {
    const line = rawLine.trim();
    if (pending === '' && (line === '' || line.startsWith('#'))) {
      continue;
    }
    pending = pending === '' ? line : `${pending} ${line}`;
    if (pending.endsWith('\\')) {
      pending = pending.slice(0, -1).trimEnd();
      continue;
    }
    instructions.push(pending);
    pending = '';
  }
  if (pending !== '') {
    instructions.push(pending);
  }
  return instructions;
}

function dockerfileStages(dockerfile: string): DockerfileStage[] {
  const stages: DockerfileStage[] = [];
  for (const instruction of dockerfileInstructions(dockerfile)) {
    const fromMatch = instruction.match(/^FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?$/i);
    if (fromMatch) {
      const stage: DockerfileStage = {
        base: fromMatch[1],
        name: fromMatch[2] ?? `stage-${stages.length}`,
        body: '',
      };
      stages.push(stage);
      continue;
    }
    const current = stages[stages.length - 1];
    if (current) {
      current.body = current.body === '' ? instruction : `${current.body}\n${instruction}`;
    }
  }
  return stages;
}

function stageContaining(
  stages: DockerfileStage[],
  instructionPattern: RegExp,
): DockerfileStage | undefined {
  return stages.find((stage) => instructionPattern.test(stage.body));
}

function resolveStageReference(
  stages: DockerfileStage[],
  reference: string | undefined,
): DockerfileStage | undefined {
  if (reference === undefined) {
    return undefined;
  }
  if (/^\d+$/.test(reference)) {
    return stages[Number(reference)];
  }
  return stages.find((stage) => stage.name === reference);
}

function copyInstructions(stageBody: string): CopyInstruction[] {
  return stageBody
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^COPY\s/i.test(line))
    .map((line) => {
      const tokens = line.replace(/^COPY\s+/i, '').trim().split(/\s+/);
      const flags = tokens.filter((token) => token.startsWith('--'));
      const operands = tokens.filter((token) => !token.startsWith('--'));
      const fromFlag = flags.find((flag) => flag.startsWith('--from='));
      return {
        from: fromFlag?.slice('--from='.length),
        sources: operands.slice(0, -1),
        destination: operands[operands.length - 1] ?? '',
      };
    });
}

function copySourceMatches(source: string, name: string): boolean {
  const normalised = source.replace(/\/+$/, '');
  return normalised === name || normalised.endsWith(`/${name}`);
}

function isAllowedRuntimeCopySource(source: string): boolean {
  return ['build', 'node_modules', 'package.json'].some((name) => copySourceMatches(source, name));
}

function copiesSource(copies: CopyInstruction[], name: string): boolean {
  return copies.some((copy) => copy.sources.some((source) => copySourceMatches(source, name)));
}

function dockerignorePatternRegex(pattern: string): RegExp {
  let source = '^';
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index];
    if (character === '*') {
      if (pattern[index + 1] === '*') {
        source += '.*';
        index += 1;
      } else {
        source += '[^/]*';
      }
    } else if (character === '?') {
      source += '.';
    } else if ('\\^$+.()[]{}|'.includes(character)) {
      source += `\\${character}`;
    } else {
      source += character;
    }
  }
  return new RegExp(`${source}(?:/.*)?$`);
}

function dockerignoreMatches(pattern: string, path: string): boolean {
  const normalised = pattern.replace(/^\.?\/+/, '').replace(/\/+$/, '');
  if (normalised === '') {
    return false;
  }
  return dockerignorePatternRegex(normalised).test(path);
}

function dockerignoreExcludesPath(ignore: string, path: string): boolean {
  let excluded = false;
  for (const rawLine of ignore.split('\n')) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) {
      continue;
    }
    const negated = line.startsWith('!');
    const pattern = negated ? line.slice(1).trim() : line;
    if (dockerignoreMatches(pattern, path)) {
      excluded = !negated;
    }
  }
  return excluded;
}

function deploymentDocumentation(): string {
  return [
    readRequiredFile('../../docs/freeflow-v1/deployment.md'),
    readOptionalFile('../../README.md'),
  ].join('\n');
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

describe('production Dockerfile', () => {
  it('builds in a Node 24 builder stage with devDependencies', () => {
    const dockerfile = readRequiredFile('../../Dockerfile');
    const stages = dockerfileStages(dockerfile);
    const builder = stageContaining(stages, /^RUN\s+.*\bnpm run build\b/m);
    const builderBody = builder?.body ?? '';

    expect(stages.length).toBeGreaterThanOrEqual(3);
    expect(builder).toBeDefined();
    expect(builder?.base).toMatch(/^node:24(?:[.-][\w.-]+)?(?:@sha256:[a-f0-9]+)?$/);
    expect(builderBody).toMatch(/^RUN\s+.*\bnpm ci\b/m);
    expect(builderBody).not.toMatch(/--omit=dev/);
    expect(builderBody).toMatch(/^RUN\s+.*\bnpm run build\b/m);
  });

  it('installs production dependencies in a separate stage and forwards only node_modules', () => {
    const stages = dockerfileStages(readRequiredFile('../../Dockerfile'));
    const buildStage = stageContaining(stages, /^RUN\s+.*\bnpm run build\b/m);
    const productionDependencies = stageContaining(
      stages,
      /^RUN\s+.*\bnpm ci --omit=dev --ignore-scripts\b/m,
    );
    const runtime = stages[stages.length - 1];

    expect(productionDependencies).toBeDefined();
    expect(productionDependencies).not.toBe(buildStage);
    expect(runtime).toBeDefined();
    expect(runtime).not.toBe(productionDependencies);

    const runtimeCopies = copyInstructions(runtime?.body ?? '').filter(
      (copy) => resolveStageReference(stages, copy.from) === productionDependencies,
    );

    expect(runtimeCopies).toHaveLength(1);
    expect(runtimeCopies[0]?.sources.length).toBeGreaterThan(0);
    for (const source of runtimeCopies[0]?.sources ?? []) {
      expect(copySourceMatches(source, 'node_modules')).toBe(true);
    }
  });

  it('copies only the runtime allowlist into the final stage', () => {
    const stages = dockerfileStages(readRequiredFile('../../Dockerfile'));
    const runtime = stages[stages.length - 1];
    const runtimeBody = runtime?.body ?? '';
    const copies = copyInstructions(runtimeBody);

    expect(runtime).toBeDefined();
    expect(copiesSource(copies, 'build')).toBe(true);
    expect(copiesSource(copies, 'node_modules')).toBe(true);
    expect(copiesSource(copies, 'package.json')).toBe(true);
    for (const copy of copies) {
      for (const source of copy.sources) {
        expect(
          isAllowedRuntimeCopySource(source),
          `${source} should not enter the final image`,
        ).toBe(true);
      }
    }
    expect(runtimeBody).not.toMatch(/^COPY\s+(?:--\S+\s+)*\.(?:\s|$)/m);
    expect(runtimeBody).not.toMatch(/^COPY\s+(?:--\S+\s+)*package-lock\.json(?:\s|$)/m);
  });

  it('runs as the non-root node user with production settings and the start script', () => {
    const stages = dockerfileStages(readRequiredFile('../../Dockerfile'));
    const runtime = stages[stages.length - 1];
    const runtimeBody = runtime?.body ?? '';

    expect(runtime).toBeDefined();
    expect(runtimeBody).toMatch(/^USER\s+node(?::node)?\s*$/m);
    expect(runtimeBody).toMatch(/^ENV\s+NODE_ENV[=\s]+production\b/m);
    expect(runtimeBody).toMatch(/^(?:CMD|ENTRYPOINT)\s+.*npm["',\s]*run["',\s]*start/m);
    expect(runtimeBody).not.toMatch(/^ENV\s+PORT\b/m);
    expect(runtimeBody).not.toMatch(/^ARG\s+PORT\b/m);
  });

  it('takes secrets from the platform instead of the image', () => {
    const dockerfile = readRequiredFile('../../Dockerfile');

    expect(dockerfile).not.toMatch(
      /^\s*(?:ARG|ENV)\s+(?:PORT|DATABASE_URL|DATABASE_SSL|ORIGIN|BETTER_AUTH_SECRET|YOUTUBE_API_KEY|SENTRY_DSN)\b/m,
    );
    expect(dockerfile).not.toMatch(/^\s*(?:COPY|ADD)\s+.*\.env(?:\s|$)/m);
  });
});

describe('Docker build context', () => {
  it('excludes repository-only paths the builder does not need', () => {
    const ignore = readRequiredFile('../../.dockerignore');
    const excludedPaths = [
      '.git',
      'docs',
      '.opencode',
      'AGENTS.md',
      'README.md',
      '.github',
      '.svelte-kit',
      'test-results',
      'playwright-report',
      '.env.example',
      '.env',
      '.env.local',
    ];

    for (const path of excludedPaths) {
      expect(dockerignoreExcludesPath(ignore, path), `${path} should be excluded`).toBe(true);
    }
  });

  it('keeps every builder input in the build context', () => {
    const ignore = readRequiredFile('../../.dockerignore');
    const builderInputs = [
      'src',
      'svelte.config.js',
      'vite.config.ts',
      'vite.migrate.config.ts',
      'tsconfig.json',
      'eslint.config.js',
      '.prettierrc',
      'scripts',
      'static',
      'drizzle',
      'package.json',
      'package-lock.json',
    ];

    for (const path of builderInputs) {
      expect(
        dockerignoreExcludesPath(ignore, path),
        `${path} should stay in the build context`,
      ).toBe(false);
    }
  });
});

describe('deployment documentation', () => {
  it('documents the production image contract and commands', () => {
    const documentation = deploymentDocumentation();

    expect(documentation).toMatch(/Dockerfile/);
    expect(documentation).toMatch(/Node(?:\.js)? 24|node:24/);
    expect(documentation).toMatch(/npm ci --omit=dev --ignore-scripts/);
    expect(documentation).toMatch(/docker build/);
    expect(documentation).toMatch(/docker run/);
    for (const path of [
      'build/index.js',
      'build/client',
      'build/migrate.js',
      'build/revision.js',
      'build/drizzle',
    ]) {
      expect(documentation).toContain(path);
    }
    expect(documentation).toMatch(/npm run db:migrate/);
    expect(documentation).toMatch(/npm run start/);
    expect(documentation).toMatch(/\/health\/live/);
  });

  it('documents the required image configuration without secret values', () => {
    const documentation = deploymentDocumentation();
    const requiredSettings = [
      'NODE_ENV',
      'DATABASE_URL',
      'DATABASE_SSL',
      'ORIGIN',
      'BETTER_AUTH_SECRET',
      'PORT',
    ];

    for (const setting of requiredSettings) {
      expect(documentation).toContain(setting);
    }
    expect(documentation).toMatch(/platform (?:secret|variables)|Railway variables/i);
  });

  it('records the source branch, commit SHA and Dockerfile builder', () => {
    const documentation = deploymentDocumentation();

    expect(documentation).toMatch(/feature\/freeflow-v1/);
    expect(documentation).toMatch(/\bmain\b/);
    expect(documentation).toMatch(/commit SHA/i);
    expect(documentation).toMatch(/builder/i);
    expect(documentation).toMatch(/Railpack/);
    expect(documentation).toMatch(/Dockerfile builder|Docker builder/i);
    expect(documentation).toMatch(/auto.?detect/i);
    expect(documentation).toMatch(/select[^\n]*Dockerfile|Dockerfile[^\n]*select/i);
  });

  it('documents rollback by redeploying the prior release', () => {
    const documentation = deploymentDocumentation();

    expect(documentation).toMatch(/rollback/i);
    expect(documentation).toMatch(/(?:redeploy|re-deploy)[^\n]*(?:prior|previous)/i);
    expect(documentation).toMatch(/prior healthy|previous healthy|prior release/i);
  });

  it('documents the main staging-evidence gate while earlier deploys stay open', () => {
    const documentation = deploymentDocumentation();

    expect(documentation).toMatch(
      /\bmain\b[^\n]*(?:staging|evidence)|(?:staging|evidence)[^\n]*\bmain\b/i,
    );
    expect(documentation).toMatch(/staging[^\n]*health|health[^\n]*staging/i);
    expect(documentation).toMatch(/production-smoke/);
    expect(documentation).toMatch(/image[- ]content (?:evidence|assertions?)/i);
    expect(documentation).toMatch(/not gated|ungated|does not gate/i);
    expect(documentation).toMatch(/earlier staging/i);
  });

  it('documents migration and health-check failures that keep the healthy service serving', () => {
    const documentation = deploymentDocumentation();

    expect(documentation).toMatch(/failed (?:pre-deploy )?migration|migration fail/i);
    expect(documentation).toMatch(/failed (?:health|readiness) check|health check fail/i);
    expect(documentation).toMatch(/previous healthy|prior healthy|prior release/i);
    expect(documentation).toMatch(/traffic/i);
  });

  it('documents that production smoke fails on a dev-only runtime tool', () => {
    const documentation = deploymentDocumentation();

    expect(documentation).toMatch(/production-smoke/);
    expect(documentation).toMatch(/dev-only|development-only/i);
  });
});

describe('production smoke workflow', () => {
  it('runs on pull requests and pushes that include main', () => {
    const workflow = readRequiredFile('../../.github/workflows/ci.yml');
    const triggers = workflowTriggers(workflow);

    expect(triggers).toMatch(/pull_request:/);
    expect(pushIncludesMain(triggers)).toBe(true);
  });

  it('builds the production image and runs the pre-deploy migration against PostgreSQL 18', () => {
    const workflow = readRequiredFile('../../.github/workflows/ci.yml');
    const job = workflowJob(workflow, 'production-smoke');

    expect(job).not.toBe('');
    expect(job).toMatch(/postgres:18/);
    expect(job).toMatch(/(?:docker\s+(?:buildx\s+)?build|docker\/build-push-action)/);
    expect(job).toMatch(/db:migrate/);
    expect(job).toMatch(/DATABASE_URL/);
    expect(job).toMatch(/ORIGIN/);
    expect(job).toMatch(/docker run/);
    expect(job).not.toMatch(/^\s*- run:\s*npm ci --omit=dev\s*$/m);
    expect(job).not.toMatch(/^\s*- run:\s*npm run build\s*$/m);
  });

  it('starts the image, checks liveness and compares the applied and expected revision', () => {
    const workflow = readRequiredFile('../../.github/workflows/ci.yml');
    const job = workflowJob(workflow, 'production-smoke');

    expect(job).toMatch(/npm run start/);
    expect(job).toMatch(/\/health\/live/);
    expect(job).toMatch(/build\/revision\.js/);
    expect(job).toMatch(/\b200\b|--fail|curl\s+-[a-zA-Z]*f/);
    expect(job).toMatch(/revision/i);
    expect(job).toMatch(/expected/i);
    expect(job).toMatch(/applied/i);
  });

  it('asserts the image presence and absence contract', () => {
    const workflow = readRequiredFile('../../.github/workflows/ci.yml');
    const job = workflowJob(workflow, 'production-smoke');
    const lowerJob = job.toLowerCase();
    const presentPaths = [
      'build/index.js',
      'build/client',
      'build/migrate.js',
      'build/revision.js',
      'build/drizzle/meta/_journal.json',
      'package.json',
      'node_modules/pg',
    ];
    const absentPaths = [
      'src',
      'tests',
      'docs',
      '.opencode',
      '.git',
      'AGENTS.md',
      'README.md',
      'Makefile',
      '.github',
      '.svelte-kit',
      'compose.yaml',
      'docker/',
      '.env.example',
      'package-lock.json',
    ];

    for (const path of presentPaths) {
      expect(job, `${path} should be asserted present`).toContain(path);
    }
    for (const path of absentPaths) {
      expect(job, `${path} should be asserted absent`).toContain(path);
    }
    expect(job).toMatch(/(?<!build\/)\bdrizzle\b/);
    for (const marker of ['vite', 'typescript', 'drizzle-kit', 'tsx']) {
      expect(lowerJob, `${marker} should be asserted absent`).toContain(marker);
    }
  });

  it('runs the migration from an unrelated working directory', () => {
    const workflow = readRequiredFile('../../.github/workflows/ci.yml');
    const job = workflowJob(workflow, 'production-smoke');

    expect(job).toMatch(/db:migrate/);
    expect(job).toMatch(/(?:working-directory:|-w\s|--workdir[= ])/);
  });

  it('does not install build tooling for the runtime migration or start', () => {
    const workflow = readRequiredFile('../../.github/workflows/ci.yml');
    const job = workflowJob(workflow, 'production-smoke');

    expect(job).not.toMatch(/\bnpm ci\b/);
    expect(job).not.toMatch(/(?:npx|npm\s+exec)\s+tsx/);
  });

  it('keeps verify and e2e source-based', () => {
    const workflow = readRequiredFile('../../.github/workflows/ci.yml');
    const verifyJob = workflowJob(workflow, 'verify');
    const e2eJob = workflowJob(workflow, 'e2e');

    expect(verifyJob).toMatch(/^\s*- run:\s*npm ci\s*$/m);
    expect(verifyJob).toMatch(/^\s*- run:\s*npm run verify\s*$/m);
    expect(e2eJob).toMatch(/^\s*- run:\s*npm ci\s*$/m);
    expect(e2eJob).toMatch(/^\s*- run:\s*npm run test:e2e\s*$/m);
    expect(verifyJob).not.toMatch(/docker\s+(?:buildx\s+)?build/);
    expect(e2eJob).not.toMatch(/docker\s+(?:buildx\s+)?build/);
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
