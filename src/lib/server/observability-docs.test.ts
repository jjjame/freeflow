import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function readRepositoryFile(path: string): string {
  return readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
}

function operationalDocumentation(): string {
  return `${readRepositoryFile('README.md')}\n${readRepositoryFile('docs/freeflow-v1/deployment.md')}`;
}

describe('observability runbook', () => {
  it('documents server-side, errors-only Sentry capture and the redaction exclusions', () => {
    const docs = operationalDocumentation();

    expect(docs).toContain('Sentry');
    expect(docs).toMatch(/server[- ]side/i);
    expect(docs).toMatch(/errors?[- ]only|exceptions?[- ]only/i);
    for (const excluded of [
      /favourites?/i,
      /preferences?/i,
      /daily selection/i,
      /recommendation history/i,
      /search (?:text|terms?|queries|strings?)/i,
      /cookies?/i,
      /authorization/i,
      /admin (?:request )?bod(?:y|ies)/i,
      /passwords?/i,
      /api keys?/i,
      /DSN/i,
    ]) {
      expect(docs).toMatch(excluded);
    }
    expect(docs).toMatch(/query[- ]strings?|query parameters?/i);
    expect(docs).toMatch(/(strip|allowlist|sanitise|sanitize|redact)[\s\S]{0,160}query/i);
    expect(docs).toMatch(/no session replay|does not (?:record|collect) session replay/i);
    expect(docs).toMatch(/no user feedback|does not (?:collect|accept) (?:user )?feedback/i);
    expect(docs).toMatch(/no profiling|does not profile/i);
    expect(docs).toMatch(
      /no custom (?:analytics )?events?|does not (?:send|record) custom events?/i,
    );
    expect(docs).toMatch(/no (?:client )?breadcrumbs?|does not (?:send|record) breadcrumbs?/i);
    expect(docs).toMatch(/DOM|interaction data/i);
  });

  it('documents monitors, the operator alert destination, dashboards and observed baselines', () => {
    const docs = operationalDocumentation();

    expect(docs).toContain('freeflow-sync');
    expect(docs).toContain('0 */6 * * *');
    expect(docs).toMatch(/6[- ]hour|six[- ]hour|six hours/i);
    expect(docs).toMatch(/UTC/);
    expect(docs).toContain('freeflow-uptime');
    expect(docs).toMatch(/readiness/i);
    expect(docs).toMatch(
      /alert (?:destination|recipient|channel|receiver)|notification destination|operator notification/i,
    );
    expect(docs).toMatch(/Railway[\s\S]{0,200}(?:dashboard|metrics)/i);
    expect(docs).toMatch(/latency/i);
    expect(docs).toMatch(/error (?:rate|count|volume)|failures?/i);
    expect(docs).toMatch(/resource (?:use|usage|consumption)/i);
    expect(docs).toMatch(/baseline/i);
    expect(docs).toMatch(/observed|current|recorded/i);
  });

  it('does not promise an SLA, uptime guarantee, availability percentage or engagement metric', () => {
    const docs = operationalDocumentation();

    expect(docs).not.toMatch(/\b9{2,3}(?:\.\d+)?\s*%\s*(?:uptime|availability)/i);
    expect(docs).not.toMatch(
      /\b(?:uptime|availability)\s+(?:guarantee|guaranteed|target|commitment)\b/i,
    );
    expect(docs).not.toMatch(
      /\b(?:guarantee|guarantees|guaranteed|promise|promises|commits?|commitment)\b[^.]{0,80}\b(?:SLA|uptime|availability)\b/i,
    );
    expect(docs).not.toMatch(/\bengagement (?:metric|rate|goal|target|score)\b/i);
    expect(docs).not.toMatch(
      /(?<!not )(?<!never )(?<!n't )\b(?:tracks?|collects?|uses?)\s+(?:visitor|user)\s+(?:analytics|tracking|metrics?)\b/i,
    );
    expect(docs).toMatch(
      /no (?:numerical |approved |unapproved )?(?:SLA|service[- ]level agreement|uptime guarantee|availability (?:percentage|target)|engagement metric|user tracking)/i,
    );
  });

  it('documents the error-tracking DSN and environment for web and sync services', () => {
    const readme = readRepositoryFile('README.md');
    const deployment = readRepositoryFile('docs/freeflow-v1/deployment.md');

    expect(readme).toContain('SENTRY_DSN');
    expect(readme).toContain('SENTRY_ENVIRONMENT');
    expect(deployment).toContain('SENTRY_DSN');
    expect(deployment).toContain('SENTRY_ENVIRONMENT');
    const syncSection = deployment.slice(
      deployment.toLowerCase().indexOf('## scheduled sync service'),
    );
    expect(syncSection).toContain('SENTRY_DSN');
    expect(syncSection).toContain('SENTRY_ENVIRONMENT');
    expect(syncSection).toMatch(/cron monitor|monitor slug|alert environment/i);
    expect(deployment).toMatch(
      /(?:plan|retention)[\s\S]{0,160}(?:Sentry settings|Sentry dashboard|operator)/i,
    );
    expect(deployment).not.toMatch(/(?:Developer|Team)[^.]{0,40}(?:30|90)[- ]day/i);
    expect(readme).not.toMatch(/(?:Developer|Team)[^.]{0,40}(?:30|90)[- ]day/i);
  });

  it('keeps literal DSNs and non-local database URLs out of documentation and the privacy text', () => {
    const allowedDatabaseUrls = new Set([
      'postgres://freeflow:freeflow@127.0.0.1:5432/freeflow',
      'postgres://freeflow:freeflow@127.0.0.1:5432/freeflow_test',
    ]);
    const texts = [
      readRepositoryFile('README.md'),
      readRepositoryFile('docs/freeflow-v1/deployment.md'),
      readRepositoryFile('src/routes/privacy/data-request/+page.svelte'),
    ];

    for (const text of texts) {
      expect(text).not.toMatch(/https?:\/\/[^\s/@]+@[^\s/]+\/\d+/i);
      const databaseUrls = text.match(/postgres(?:ql)?:\/\/[^\s`"'|)]*/gi) ?? [];
      for (const databaseUrl of databaseUrls) {
        expect(allowedDatabaseUrls.has(databaseUrl)).toBe(true);
      }
    }
    const privacy = readRepositoryFile('src/routes/privacy/data-request/+page.svelte');
    expect(privacy).toMatch(/Sentry/i);
    expect(privacy).toMatch(/server[- ]side/i);
  });
});
