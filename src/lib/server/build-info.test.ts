import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readBuildInfo } from './build-info';

const shippedJournal = JSON.parse(
  readFileSync(new URL('../../../drizzle/meta/_journal.json', import.meta.url), 'utf8'),
) as { entries: Array<{ when: number }> };
const expectedRevision = Math.max(...shippedJournal.entries.map((entry) => entry.when));

describe('build info', () => {
  it('returns trimmed Railway branch and commit values', () => {
    const info = readBuildInfo({
      RAILWAY_GIT_BRANCH: '  feature/freeflow-v1  ',
      RAILWAY_GIT_COMMIT_SHA: '  78205f21331983563ee08986613026ab196a4167  ',
    });

    expect(info).toEqual({
      branch: 'feature/freeflow-v1',
      commit: '78205f21331983563ee08986613026ab196a4167',
      expectedRevision,
    });
  });

  it('returns null for missing or blank branch values', () => {
    expect(readBuildInfo({}).branch).toBeNull();
    expect(readBuildInfo({ RAILWAY_GIT_BRANCH: '' }).branch).toBeNull();
    expect(readBuildInfo({ RAILWAY_GIT_BRANCH: '   ' }).branch).toBeNull();
  });

  it('returns null for missing or blank commit values', () => {
    expect(readBuildInfo({}).commit).toBeNull();
    expect(readBuildInfo({ RAILWAY_GIT_COMMIT_SHA: '' }).commit).toBeNull();
    expect(readBuildInfo({ RAILWAY_GIT_COMMIT_SHA: '   ' }).commit).toBeNull();
  });

  it('reports the committed migration revision', () => {
    expect(readBuildInfo({}).expectedRevision).toBe(expectedRevision);
  });

  it('does not include unrelated environment values', () => {
    const info = readBuildInfo({
      RAILWAY_GIT_BRANCH: 'feature/freeflow-v1',
      RAILWAY_GIT_COMMIT_SHA: '78205f21331983563ee08986613026ab196a4167',
      DATABASE_URL: 'postgres://freeflow:database-password-marker@db.internal:5432/freeflow',
      BETTER_AUTH_SECRET: 'better-auth-secret-marker',
      YOUTUBE_API_KEY: 'youtube-key-marker',
      SENTRY_DSN: 'https://sentry.example.com/secret-marker',
      VISITOR_PREFERENCES: 'preference-marker',
    });
    const serialised = JSON.stringify(info);

    expect(Object.keys(info).sort()).toEqual(['branch', 'commit', 'expectedRevision']);
    expect(serialised).not.toContain('DATABASE_URL');
    expect(serialised).not.toContain('database-password-marker');
    expect(serialised).not.toContain('better-auth-secret-marker');
    expect(serialised).not.toContain('youtube-key-marker');
    expect(serialised).not.toContain('secret-marker');
    expect(serialised).not.toContain('preference-marker');
  });
});
