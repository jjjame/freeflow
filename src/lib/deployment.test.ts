import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadConfig } from './server/config';

const deploymentDocument = '../../docs/freeflow-v1/deployment.md';

type RailwayConfig = {
  build?: {
    builder?: string;
  };
  deploy?: {
    healthcheckPath?: string;
    preDeployCommand?: string;
  };
};

type Lockfile = {
  lockfileVersion?: number;
};

function repositoryPath(relativePath: string): string {
  return fileURLToPath(new URL(relativePath, import.meta.url));
}

function readRequiredFile(relativePath: string): string {
  const path = repositoryPath(relativePath);
  expect(existsSync(path), `${relativePath} should exist`).toBe(true);
  return readFileSync(path, 'utf8');
}

function readRequiredJson<T>(relativePath: string): T {
  return JSON.parse(readRequiredFile(relativePath)) as T;
}

describe('deployment documentation', () => {
  it('exists', () => {
    expect(
      existsSync(repositoryPath(deploymentDocument)),
      `${deploymentDocument} should exist`,
    ).toBe(true);
  });

  it('documents the staging and production source branches', () => {
    const notes = readRequiredFile(deploymentDocument);

    expect(notes).toMatch(/staging/i);
    expect(notes).toContain('feature/freeflow-v1');
    expect(notes).toMatch(/production/i);
    expect(notes).toMatch(/\bmain\b/);
  });

  it('documents the public staging URL', () => {
    expect(readRequiredFile(deploymentDocument)).toContain(
      'https://freeflow-staging.up.railway.app/',
    );
  });

  it('documents the health routes and readiness revision rule', () => {
    const notes = readRequiredFile(deploymentDocument);

    expect(notes).toContain('/health/live');
    expect(notes).toContain('/health/ready');
    expect(notes).toContain('/health/version');
    expect(notes).toMatch(/readiness|ready/i);
    expect(notes).toMatch(/\b(?:ahead|at least|greater than or equal)\b/i);
    expect(notes).toMatch(/\bbehind\b/i);
    expect(notes).toMatch(/\bunreachable\b|\bconnection\b|\bconnect\b/i);
    expect(notes).toContain('503');
  });

  it('documents the pre-deploy migration and Railway health check', () => {
    const notes = readRequiredFile(deploymentDocument);

    expect(notes).toContain('npm run db:migrate');
    expect(notes).toContain('/health/ready');
    expect(notes).toMatch(/health\s*check|healthcheck/i);
    expect(notes).toMatch(/Railway/i);
  });

  it('documents failed pre-deploy migration and readiness behaviour', () => {
    const notes = readRequiredFile(deploymentDocument);

    expect(notes).toMatch(/pre-?deploy/i);
    expect(notes).toMatch(/fail/i);
    expect(notes).toMatch(/previous|prior/i);
    expect(notes).toMatch(/healthy/i);
    expect(notes).toMatch(/traffic|serving|serve/i);
    expect(notes).toMatch(/operator/i);
    expect(notes).toMatch(/visible|alert|notice/i);
  });

  it('documents the rollback runbook', () => {
    const notes = readRequiredFile(deploymentDocument);

    expect(notes).toMatch(/rollback/i);
    expect(notes).toMatch(/prior|previous/i);
    expect(notes).toMatch(/Railway/i);
    expect(notes).toMatch(/release/i);
    expect(notes).toMatch(/branch/i);
    expect(notes).toMatch(/commit\s*(?:sha|hash)/i);
    expect(notes).toMatch(/readiness|health\s*check/i);
    expect(notes).toMatch(/backup/i);
    expect(notes).toMatch(/destructive/i);
  });

  it('documents the operator deployment record', () => {
    const notes = readRequiredFile(deploymentDocument);

    expect(notes).toMatch(/deployment\s+(?:record|evidence|log)/i);
    expect(notes).toMatch(/branch/i);
    expect(notes).toMatch(/commit\s*(?:sha|hash)/i);
    expect(notes).toMatch(/builder/i);
    expect(notes).toMatch(/health/i);
  });

  it('documents dependency update review with reproducible lockfile installs', () => {
    const notes = readRequiredFile(deploymentDocument);

    expect(notes).toMatch(/lockfile/i);
    expect(notes).toContain('npm ci');
    expect(notes).toMatch(/reproducib/i);
    expect(notes).toMatch(/security[\s\S]{0,40}(?:review|update)|update[\s\S]{0,40}review/i);
    expect(notes).toMatch(/record/i);
    expect(notes).toMatch(/before\s+(?:deploy|deployment|accepting)/i);
  });

  it('documents the required staging web variables and XFF_DEPTH', () => {
    const documentedStagingConfig: Record<string, string | undefined> = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://freeflow:staging-password@db.internal:5432/freeflow',
      DATABASE_SSL: 'require',
      ORIGIN: 'https://freeflow-staging.up.railway.app',
      BETTER_AUTH_SECRET:
        'better-auth-secret-value-0123456789abcdef0123456789abcdef0123456789abcdef',
      XFF_DEPTH: '1',
    };

    expect(() => loadConfig('web', documentedStagingConfig)).not.toThrow();
    expect(loadConfig('web', documentedStagingConfig).xffDepth).toBe(1);
    expect(() => loadConfig('web', { ...documentedStagingConfig, XFF_DEPTH: undefined })).toThrow(
      /XFF_DEPTH/,
    );

    const notes = readRequiredFile(deploymentDocument);

    expect(notes).toContain('BETTER_AUTH_SECRET');
    for (const variable of ['XFF_DEPTH', 'PROTOCOL_HEADER', 'HOST_HEADER', 'ADDRESS_HEADER']) {
      expect(notes).toContain(variable);
    }
    expect(notes).toContain('XFF_DEPTH=1');
  });

  it('documents the approved security headers', () => {
    const notes = readRequiredFile(deploymentDocument);

    for (const header of [
      'Content-Security-Policy',
      'Strict-Transport-Security',
      'X-Frame-Options',
      'Referrer-Policy',
      'X-Content-Type-Options',
    ]) {
      expect(notes).toContain(header);
    }
  });

  it('documents the log redaction rule', () => {
    const notes = readRequiredFile(deploymentDocument);

    expect(notes).toContain('DATABASE_URL');
    expect(notes).toMatch(/secrets?/i);
    expect(notes).toMatch(/SQL parameters/i);
    expect(notes).toMatch(/visitor preferences/i);
    expect(notes).toMatch(/favourites/i);
    expect(notes).toMatch(/logs?/i);
    expect(notes).toMatch(/never|must not|does not/i);
  });
});

describe('Railway configuration', () => {
  it('selects the Dockerfile builder and sets the readiness health check and pre-deploy migration command', () => {
    const config = readRequiredJson<RailwayConfig>('../../railway.json');

    expect(config.build?.builder).toBe('DOCKERFILE');
    expect(config.deploy?.healthcheckPath).toBe('/health/ready');
    expect(config.deploy?.preDeployCommand).toBe('npm run db:migrate');
  });
});

describe('dependency installation', () => {
  it('installs the committed lockfile with npm ci and a production-only image stage', () => {
    const workflow = readRequiredFile('../../.github/workflows/ci.yml');
    const dockerfile = readRequiredFile('../../Dockerfile');
    const lockfile = readRequiredJson<Lockfile>('../../package-lock.json');

    expect(workflow).toMatch(/^\s*-\s*run:\s*npm ci\s*$/m);
    expect(dockerfile).toMatch(/^RUN\s+.*\bnpm ci\b/m);
    expect(dockerfile).toMatch(/^RUN\s+.*\bnpm ci --omit=dev --ignore-scripts\b/m);
    expect(lockfile.lockfileVersion).toBeGreaterThan(0);
  });
});
