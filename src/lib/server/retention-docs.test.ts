import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function readRepositoryFile(path: string): string {
  return readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
}

function operationalDocumentation(): string {
  return `${readRepositoryFile('README.md')}\n${readRepositoryFile('docs/freeflow-v1/deployment.md')}`;
}

describe('retention and data-request documentation', () => {
  it('documents the ninety-day retention schedule, boundary and catalog guarantees', () => {
    const docs = operationalDocumentation();

    expect(docs).toMatch(/90\s*-?\s*day/i);
    expect(docs).toMatch(/(boundary|exactly)/i);
    expect(docs).toMatch(/retain/i);
    expect(docs).toMatch(/older/i);
    expect(docs).toMatch(/active admins?[^.]{0,80}(intact|unchanged|retained)/i);
    expect(docs).toMatch(/disabled admins?/i);
    expect(docs).toMatch(/anonymis|anonymiz|remov|delet/i);
    expect(docs).toMatch(/(without|never|not)[^.]{0,80}(restor|enabl|access)/i);
    expect(docs).toMatch(/catalog[^.]{0,60}(untouched|unchanged|not changed)/i);
  });

  it('documents Railway cron scheduling, the compiled job and the manual trigger', () => {
    const docs = operationalDocumentation();

    expect(docs).toMatch(/Railway cron/i);
    expect(docs).toContain('npm run jobs:retention');
    expect(docs).toMatch(/daily|every day/i);
    expect(docs).toMatch(/\d+\s+\d+\s+\*\s+\*\s+\*/);
    expect(docs).toMatch(/manual|admin trigger/i);
  });

  it('documents the authorised operators and guarded export/deletion procedure', () => {
    const docs = operationalDocumentation();

    expect(docs).toMatch(/authorised operators|authorized operators/i);
    expect(docs).toMatch(/authenticated (admins?|administrators?)/i);
    expect(docs).toMatch(/GitHub/);
    expect(docs).toMatch(/Railway/);
    expect(docs).toMatch(/CLI|cron/i);
    expect(docs).toContain('/admin/retention');
    expect(docs).toMatch(/request reference/i);
    expect(docs).toMatch(/(no|never|without)[^.]{0,60}(credential|password|token|secret)/i);
  });

  it('records the actual Railway log retention without inventing a different number', () => {
    const docs = operationalDocumentation();

    expect(docs).toMatch(/Hobby/);
    expect(docs).toMatch(/(Railway|Hobby)[^.]{0,80}7[- ]day|7[- ]day[^.]{0,80}(Railway|Hobby)/i);
    expect(docs).toMatch(/#23/);
    expect(docs).toContain('2026-12-06');
    expect(docs).toMatch(/dashboard/i);
  });

  it('records active server-side Sentry error reporting and factual plan wording', () => {
    const docs = operationalDocumentation();

    expect(docs).toContain('SENTRY_DSN');
    expect(docs).toMatch(
      /Sentry[^.]{0,160}(?:error reporting|error tracking)[^.]{0,160}(?:active|enabled|on)/i,
    );
    expect(docs).toMatch(/server[- ]side/i);
    expect(docs).toMatch(/errors?[- ]only|exceptions?[- ]only/i);
    expect(docs).toMatch(/unhandled (?:exception|error)s?/i);
    expect(docs).toMatch(/admin (?:action )?failures?/i);
    expect(docs).toMatch(/sync[\s\S]{0,120}failures?/i);
    expect(docs).toMatch(/readiness[\s\S]{0,120}failures?|startup[\s\S]{0,120}failures?/i);
    expect(docs).toMatch(/SENTRY_DSN[^.]{0,120}(?:present|set|configured)/i);
    expect(docs).toMatch(
      /(?:plan|retention)[^.]{0,160}(?:Sentry settings|Sentry dashboard|Sentry plan|operator)/i,
    );
    expect(docs).toMatch(/#24/);
    expect(docs).toMatch(/secret/i);
    expect(docs).toMatch(/(never|do not|must not)[^.]{0,100}(add|commit|store)/i);
    expect(docs).toMatch(/(DSN|SENTRY_DSN)[^.]{0,100}(repository|repo|source control)/i);
    expect(docs).not.toMatch(/SENTRY_DSN[^.]{0,80}(not set|is not set|absent)/i);
    expect(docs).not.toMatch(/Sentry[^.]{0,120}(not active|inactive|not enabled)/i);
    expect(docs).not.toMatch(/(?:Developer|Team)[^.]{0,40}(?:30|90)[- ]day/i);
  });

  it('documents the secret-redaction checks over logs, audit and exports', () => {
    const docs = operationalDocumentation();

    expect(docs).toContain('scripts/secrets');
    expect(docs).toMatch(/password/i);
    expect(docs).toMatch(/tokens?/i);
    expect(docs).toMatch(/cookies?/i);
    expect(docs).toMatch(/DSNs?/i);
    expect(docs).toMatch(/connection strings?/i);
    expect(docs).toMatch(/logs?/i);
    expect(docs).toMatch(/audit/i);
    expect(docs).toMatch(/export/i);
  });

  it('documents the visitor data request, absent server history and local clearing controls', () => {
    const docs = operationalDocumentation();

    expect(docs).toContain('/privacy/data-request');
    expect(docs).toMatch(/public-user/i);
    expect(docs).toMatch(/(no|not|never)[^.]{0,80}(favourites|favorites|preferences|recommendation history)/i);
    expect(docs).toMatch(/browser/i);
    expect(docs).toMatch(/Clear my data/i);
    expect(docs).toMatch(/browser[^.]{0,80}(clear|site data)/i);
  });

  it('documents the additional synthetic administrator used for the data-request journey', () => {
    const readme = readRepositoryFile('README.md');

    expect(readme).toContain('request-admin@freeflow.test');
    expect(readme).toContain('freeflow-test-admin-password');
  });
});

describe('retention job wiring', () => {
  it('runs the compiled retention entrypoint through the jobs:retention script', () => {
    const packageJson = JSON.parse(readRepositoryFile('package.json')) as {
      scripts?: Record<string, string>;
    };
    const script = packageJson.scripts?.['jobs:retention'] ?? '';

    expect(script).toBe('node build/retention.js');
    expect(script).not.toContain('tsx');
    expect(script).not.toContain('src/');
  });

  it('compiles the retention CLI into build/retention.js', () => {
    const config = readRepositoryFile('vite.migrate.config.ts');

    expect(config).toMatch(
      /\bretention\s*:\s*['"](?:\.\/)?src\/lib\/server\/retention-cli\.ts['"]/,
    );
  });

  it('asserts the retention artifact is present in the production image', () => {
    const workflow = readRepositoryFile('.github/workflows/ci.yml');
    const imageContentsMatch = workflow.match(
      /- name: Assert the image contents\n([\s\S]*?)(?=\n\s*- name:)/,
    );

    expect(imageContentsMatch).not.toBeNull();
    expect(imageContentsMatch?.[1] ?? '').toContain('build/retention.js');
  });
});
