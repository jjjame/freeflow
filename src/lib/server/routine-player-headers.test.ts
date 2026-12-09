import { describe, expect, it } from 'vitest';
import { buildSecurityHeaders } from './security-headers';

function directiveSources(policy: string, name: string): string[] {
  const directive = policy
    .split(';')
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(`${name} `));
  return directive ? directive.split(/\s+/).slice(1) : [];
}

describe('routine player security headers', () => {
  const headers = buildSecurityHeaders({ production: false, nonce: 'test-nonce-value' });
  const policy = headers['Content-Security-Policy'] ?? '';

  it('allows exactly the required YouTube frame origins', () => {
    expect(directiveSources(policy, 'frame-src')).toEqual([
      'https://www.youtube-nocookie.com',
      'https://www.youtube.com',
    ]);
  });

  it('never allows a wildcard, scheme-only or YouTube script source', () => {
    const allSources = policy
      .split(';')
      .flatMap((directive) => directive.trim().split(/\s+/).slice(1));
    const scriptSources = directiveSources(policy, 'script-src');
    expect(allSources).not.toContain('*');
    expect(allSources).not.toContain('https:');
    expect(scriptSources.some((source) => source.includes('youtube'))).toBe(false);
  });

  it('disables media sources and limits connections to the application', () => {
    expect(directiveSources(policy, 'media-src')).toEqual(["'none'"]);
    expect(directiveSources(policy, 'connect-src')).toEqual(["'self'"]);
  });

  it('keeps the application unframeable', () => {
    expect(directiveSources(policy, 'frame-ancestors')).toEqual(["'none'"]);
    expect(headers['X-Frame-Options']).toBe('DENY');
  });
});
