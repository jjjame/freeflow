import { describe, expect, it } from 'vitest';
import { buildSecurityHeaders } from './security-headers';

function parseDirectives(policy: string): Map<string, string[]> {
  return new Map(
    policy
      .split(';')
      .map((directive) => directive.trim())
      .filter((directive) => directive !== '')
      .map((directive) => {
        const [name, ...sources] = directive.split(/\s+/);
        return [name, sources];
      }),
  );
}

function parsePermissions(policy: string): Map<string, string> {
  return new Map(
    policy
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry !== '')
      .map((entry) => {
        const separator = entry.indexOf('=');
        return [entry.slice(0, separator).trim(), entry.slice(separator + 1).trim()];
      }),
  );
}

describe('security headers', () => {
  it('sets the approved content security policy directives', () => {
    const headers = buildSecurityHeaders({ production: false, nonce: 'test-nonce-value' });
    const directives = parseDirectives(headers['Content-Security-Policy'] ?? '');

    expect(directives.get('default-src')).toContain("'self'");
    expect(directives.get('base-uri')).toContain("'self'");
    expect(directives.get('object-src')).toContain("'none'");
    expect(directives.get('frame-ancestors')).toContain("'none'");
    expect(directives.get('form-action')).toContain("'self'");
    expect(directives.get('script-src')).toContain("'self'");
    expect(directives.get('script-src')).toContain("'nonce-test-nonce-value'");
    expect(directives.get('script-src')).not.toContain("'unsafe-inline'");
    expect(directives.get('style-src')).toContain("'self'");
    expect(directives.get('style-src')).toContain("'unsafe-inline'");
    expect(directives.get('connect-src')).toContain("'self'");
  });

  it('allows the required YouTube image and frame origins', () => {
    const directives = parseDirectives(
      buildSecurityHeaders({ production: false, nonce: 'test-nonce-value' })[
        'Content-Security-Policy'
      ] ?? '',
    );

    expect(directives.get('img-src')).toContain('https://i.ytimg.com');
    expect(directives.get('frame-src')).toContain('https://www.youtube-nocookie.com');
    expect(directives.get('frame-src')).toContain('https://www.youtube.com');
  });

  it('does not allow eval, wildcard or scheme-only sources', () => {
    const policy =
      buildSecurityHeaders({ production: false, nonce: 'test-nonce-value' })[
        'Content-Security-Policy'
      ] ?? '';
    const sources = Array.from(parseDirectives(policy).values()).flat();

    expect(policy).not.toContain("'unsafe-eval'");
    expect(sources).not.toContain('https:');
    expect(sources).not.toContain('*');
  });

  it('sets the approved response hardening headers', () => {
    const headers = buildSecurityHeaders({ production: false, nonce: 'test-nonce-value' });
    const permissions = parsePermissions(headers['Permissions-Policy'] ?? '');

    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(permissions.get('camera')).toBe('()');
    expect(permissions.get('microphone')).toBe('()');
    expect(permissions.get('geolocation')).toBe('()');
  });

  it('omits strict transport security outside production', () => {
    const headers = buildSecurityHeaders({ production: false, nonce: 'test-nonce-value' });

    expect(headers['Strict-Transport-Security']).toBeUndefined();
  });

  it('sets strict transport security in production', () => {
    const value = buildSecurityHeaders({ production: true })['Strict-Transport-Security'] ?? '';

    expect(value).toContain('max-age=');
    expect(value).toContain('includeSubDomains');
  });
});
