import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';

const productionDatabaseUrl = 'postgres://freeflow:production-password@db.internal:5432/freeflow';

const productionBetterAuthSecret =
  'better-auth-secret-value-0123456789abcdef0123456789abcdef0123456789abcdef';

const productionWeb: Record<string, string | undefined> = {
  NODE_ENV: 'production',
  DATABASE_URL: productionDatabaseUrl,
  DATABASE_SSL: 'require',
  ORIGIN: 'https://app.example.com',
  XFF_DEPTH: '1',
  PORT: '3000',
  BETTER_AUTH_SECRET: productionBetterAuthSecret,
};

function captureError(run: () => unknown): Error {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
  throw new Error('Expected configuration to be rejected');
}

describe('production configuration', () => {
  it('loads the canonical web origin and database settings', () => {
    const config = loadConfig('web', productionWeb);

    expect(config).toMatchObject({
      nodeEnv: 'production',
      databaseUrl: productionDatabaseUrl,
      databaseSsl: 'require',
      origin: 'https://app.example.com',
      xffDepth: 1,
      protocolHeader: 'x-forwarded-proto',
      hostHeader: 'x-forwarded-host',
      addressHeader: 'x-forwarded-for',
      port: 3000,
    });
  });

  it('does not expose or honour APP_ORIGIN', () => {
    const config = loadConfig('web', {
      ...productionWeb,
      APP_ORIGIN: 'https://legacy.example.com',
    });

    expect(config.origin).toBe('https://app.example.com');
    expect(config).not.toHaveProperty('appOrigin');
    expect(config).not.toHaveProperty('APP_ORIGIN');
    expect(JSON.stringify(config)).not.toContain('legacy.example.com');
  });

  it('does not fall back to APP_ORIGIN when ORIGIN is missing', () => {
    expect(() =>
      loadConfig('web', {
        ...productionWeb,
        ORIGIN: undefined,
        APP_ORIGIN: 'https://legacy.example.com',
      }),
    ).toThrow(/ORIGIN/);
  });

  it('applies the documented proxy header defaults', () => {
    const config = loadConfig('web', productionWeb);

    expect(config.protocolHeader).toBe('x-forwarded-proto');
    expect(config.hostHeader).toBe('x-forwarded-host');
    expect(config.addressHeader).toBe('x-forwarded-for');
  });

  it('never prints an invalid DATABASE_URL value', () => {
    const invalidDatabaseUrl =
      'postgres://freeflow:unique-database-secret-marker@localhost:5432/freeflow';

    const error = captureError(() =>
      loadConfig('web', { ...productionWeb, DATABASE_URL: invalidDatabaseUrl }),
    );
    const rendered = `${error.name}: ${error.message} ${String(error)}`;

    expect(rendered).toContain('DATABASE_URL');
    expect(rendered).not.toContain(invalidDatabaseUrl);
    expect(rendered).not.toContain('unique-database-secret-marker');
  });

  it.each([
    { name: 'missing', databaseUrl: undefined },
    { name: 'blank', databaseUrl: '   ' },
    { name: 'localhost', databaseUrl: 'postgres://freeflow:freeflow@localhost:5432/freeflow' },
    { name: 'loopback IPv4', databaseUrl: 'postgres://freeflow:freeflow@127.0.0.1:5432/freeflow' },
    { name: 'loopback IPv6', databaseUrl: 'postgres://freeflow:freeflow@[::1]:5432/freeflow' },
    {
      name: 'non-postgres scheme',
      databaseUrl: 'mysql://freeflow:freeflow@db.internal:3306/freeflow',
    },
    { name: 'malformed', databaseUrl: 'not-a-database-url' },
  ])('rejects a $name production DATABASE_URL', ({ databaseUrl }) => {
    expect(() => loadConfig('web', { ...productionWeb, DATABASE_URL: databaseUrl })).toThrow(
      /DATABASE_URL/,
    );
  });

  it.each([
    { name: 'sslmode', query: 'sslmode=no-verify' },
    { name: 'sslmode disable', query: 'sslmode=disable' },
    { name: 'ssl', query: 'ssl=true' },
    { name: 'sslcert', query: 'sslcert=cert.pem' },
    { name: 'sslkey', query: 'sslkey=key.pem' },
    { name: 'sslrootcert', query: 'sslrootcert=root.pem' },
    { name: 'uselibpqcompat', query: 'uselibpqcompat=true' },
  ])('rejects a $name TLS override in production DATABASE_URL', ({ query }) => {
    const databaseUrl = `postgres://freeflow:tls-secret-marker@db.internal:5432/freeflow?${query}`;
    const error = captureError(() =>
      loadConfig('web', { ...productionWeb, DATABASE_URL: databaseUrl }),
    );

    expect(error.message).toContain('DATABASE_URL');
    expect(error.message).not.toContain('tls-secret-marker');
    expect(error.message).not.toContain(databaseUrl);
  });

  it.each([
    { name: 'missing', origin: undefined },
    { name: 'blank', origin: '   ' },
    { name: 'relative', origin: '/routines' },
    { name: 'relative host', origin: 'app.example.com' },
    { name: 'plain http', origin: 'http://app.example.com' },
    { name: 'missing host', origin: 'https://' },
    { name: 'localhost', origin: 'https://localhost' },
    { name: 'loopback IPv4', origin: 'https://127.0.0.1' },
    { name: 'loopback IPv6', origin: 'https://[::1]' },
    { name: 'query string', origin: 'https://app.example.com?next=/admin' },
    { name: 'fragment', origin: 'https://app.example.com#top' },
    { name: 'userinfo', origin: 'https://user:password@app.example.com' },
  ])('rejects a $name production ORIGIN', ({ origin }) => {
    expect(() => loadConfig('web', { ...productionWeb, ORIGIN: origin })).toThrow(/ORIGIN/);
  });

  it.each([
    { name: 'missing', databaseSsl: undefined },
    { name: 'blank', databaseSsl: '   ' },
    { name: 'no-verify', databaseSsl: 'no-verify' },
    { name: 'false', databaseSsl: 'false' },
    { name: 'explicit verification bypass', databaseSsl: 'rejectUnauthorized:false' },
    { name: 'true', databaseSsl: 'true' },
  ])('rejects a $name production DATABASE_SSL', ({ databaseSsl }) => {
    expect(() => loadConfig('web', { ...productionWeb, DATABASE_SSL: databaseSsl })).toThrow(
      /DATABASE_SSL/,
    );
  });

  it('allows an explicit DATABASE_SSL disable', () => {
    const config = loadConfig('web', { ...productionWeb, DATABASE_SSL: 'disable' });

    expect(config.databaseSsl).toBe('disable');
  });

  it.each([
    { name: 'blank', value: '   ' },
    { name: 'zero', value: '0' },
    { name: 'negative', value: '-1' },
    { name: 'non-numeric', value: 'abc' },
    { name: 'fractional', value: '1.5' },
  ])('rejects a $name production XFF_DEPTH', ({ value }) => {
    expect(() => loadConfig('web', { ...productionWeb, XFF_DEPTH: value })).toThrow(/XFF_DEPTH/);
  });

  it.each(['PROTOCOL_HEADER', 'HOST_HEADER', 'ADDRESS_HEADER'])(
    'rejects a blank production %s',
    (setting) => {
      expect(() => loadConfig('web', { ...productionWeb, [setting]: '   ' })).toThrow(
        new RegExp(setting),
      );
    },
  );

  it.each([
    { name: 'blank', value: '   ' },
    { name: 'zero', value: '0' },
    { name: 'too large', value: '65536' },
    { name: 'non-numeric', value: 'abc' },
    { name: 'fractional', value: '3000.5' },
  ])('rejects a $name production PORT', ({ value }) => {
    expect(() => loadConfig('web', { ...productionWeb, PORT: value })).toThrow(/PORT/);
  });

  it.each([1, 65535])('accepts the PORT boundary %i', (port) => {
    const config = loadConfig('web', { ...productionWeb, PORT: String(port) });

    expect(config.port).toBe(port);
  });

  it('accepts an absent PORT', () => {
    const environment = { ...productionWeb };
    delete environment.PORT;

    const config = loadConfig('web', environment);

    expect(config.port).toBeUndefined();
  });

  it.each(['migrate', 'seed', 'jobs'] as const)(
    'loads the production %s role without web-only settings',
    (role) => {
      const config = loadConfig(role, {
        NODE_ENV: 'production',
        DATABASE_URL: productionDatabaseUrl,
        DATABASE_SSL: 'require',
      });

      expect(config.databaseUrl).toBe(productionDatabaseUrl);
      expect(config.databaseSsl).toBe('require');
    },
  );

  it('requires BETTER_AUTH_SECRET for production web without requiring YOUTUBE_API_KEY', () => {
    const config = loadConfig('web', productionWeb);

    expect(config.youtubeApiKey).toBeUndefined();
    expect(config.betterAuthSecret).toBe(productionBetterAuthSecret);
    expect(config.sentryDsn).toBeUndefined();
  });

  it.each([
    { name: 'missing', betterAuthSecret: undefined },
    { name: 'blank', betterAuthSecret: '   ' },
  ])('rejects a $name production BETTER_AUTH_SECRET', ({ betterAuthSecret }) => {
    expect(() =>
      loadConfig('web', { ...productionWeb, BETTER_AUTH_SECRET: betterAuthSecret }),
    ).toThrow(/BETTER_AUTH_SECRET/);
  });

  it('exposes BETTER_AUTH_SECRET and optional SENTRY_DSN when supplied', () => {
    const sentryDsn = 'https://sentry.example.com/1';

    const config = loadConfig('web', {
      ...productionWeb,
      BETTER_AUTH_SECRET: productionBetterAuthSecret,
      SENTRY_DSN: sentryDsn,
    });

    expect(config.betterAuthSecret).toBe(productionBetterAuthSecret);
    expect(config.sentryDsn).toBe(sentryDsn);
  });

  it('requires YOUTUBE_API_KEY only for the sync role', () => {
    const syncEnvironment = {
      NODE_ENV: 'production',
      DATABASE_URL: productionDatabaseUrl,
      DATABASE_SSL: 'require',
    };

    expect(() => loadConfig('sync', syncEnvironment)).toThrow(/YOUTUBE_API_KEY/);
    expect(() => loadConfig('sync', { ...syncEnvironment, YOUTUBE_API_KEY: '   ' })).toThrow(
      /YOUTUBE_API_KEY/,
    );
    const syncConfig = loadConfig('sync', { ...syncEnvironment, YOUTUBE_API_KEY: 'youtube-key' });

    expect(syncConfig.youtubeApiKey).toBe('youtube-key');
  });
});

describe('development and test configuration', () => {
  it('resolves an unset NODE_ENV to development with local defaults', () => {
    const config = loadConfig('web', {});

    expect(config.nodeEnv).toBe('development');
    expect(config.databaseUrl).toBe('postgres://freeflow:freeflow@127.0.0.1:5432/freeflow');
    expect(config.databaseSsl).toBe('disable');
    expect(config.origin).toBe('http://localhost:5173');
    expect(config.xffDepth).toBe(1);
    expect(config.protocolHeader).toBe('x-forwarded-proto');
    expect(config.hostHeader).toBe('x-forwarded-host');
    expect(config.addressHeader).toBe('x-forwarded-for');
  });

  it('loads local development web without BETTER_AUTH_SECRET', () => {
    const config = loadConfig('web', {
      NODE_ENV: 'development',
      DATABASE_URL: 'postgres://freeflow:freeflow@127.0.0.1:5432/freeflow',
    });

    expect(config.betterAuthSecret).toBeUndefined();
  });

  it('allows an explicit local http origin in development', () => {
    const config = loadConfig('web', {
      NODE_ENV: 'development',
      DATABASE_URL: 'postgres://freeflow:freeflow@127.0.0.1:5432/freeflow',
      ORIGIN: 'http://127.0.0.1:4173',
    });

    expect(config.origin).toBe('http://127.0.0.1:4173');
  });

  it('loads explicit test values', () => {
    const config = loadConfig('web', {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgres://freeflow:freeflow@127.0.0.1:5432/freeflow_test',
      ORIGIN: 'http://127.0.0.1:4173',
    });

    expect(config.nodeEnv).toBe('test');
    expect(config.origin).toBe('http://127.0.0.1:4173');
    expect(config.databaseSsl).toBe('disable');
    expect(config.xffDepth).toBe(1);
  });

  it('rejects a missing DATABASE_URL under NODE_ENV=test', () => {
    expect(() =>
      loadConfig('web', {
        NODE_ENV: 'test',
        ORIGIN: 'http://127.0.0.1:4173',
      }),
    ).toThrow(/DATABASE_URL/);
  });

  it('requires YOUTUBE_API_KEY for sync outside production too', () => {
    expect(() => loadConfig('sync', { NODE_ENV: 'development' })).toThrow(/YOUTUBE_API_KEY/);
  });
});

describe('web channel lookup configuration', () => {
  it.each([
    { name: 'absent', youtubeApiKey: undefined },
    { name: 'blank', youtubeApiKey: '   ' },
  ])('keeps web startup valid without a $name YouTube API key', ({ youtubeApiKey }) => {
    const config = loadConfig('web', { ...productionWeb, YOUTUBE_API_KEY: youtubeApiKey });

    expect(config.youtubeApiKey).toBeUndefined();
  });

  it('exposes a supplied web YouTube API key', () => {
    const config = loadConfig('web', {
      ...productionWeb,
      YOUTUBE_API_KEY: 'youtube-web-lookup-key',
    });

    expect(config.youtubeApiKey).toBe('youtube-web-lookup-key');
  });

  it('defaults the web YouTube API base URL to the official endpoint', () => {
    const config = loadConfig('web', productionWeb);

    expect(config.youtubeApiBaseUrl).toBe('https://www.googleapis.com/youtube/v3');
  });

  it('accepts a local http web YouTube API base URL in test', () => {
    const config = loadConfig('web', {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgres://freeflow:freeflow@127.0.0.1:5432/freeflow_test',
      YOUTUBE_API_BASE_URL: 'http://127.0.0.1:4173/youtube/v3',
    });

    expect(config.youtubeApiBaseUrl).toBe('http://127.0.0.1:4173/youtube/v3');
  });

  it('accepts a local http web YouTube API base URL in development', () => {
    const config = loadConfig('web', {
      NODE_ENV: 'development',
      YOUTUBE_API_BASE_URL: 'http://127.0.0.1:4173/youtube/v3',
    });

    expect(config.youtubeApiBaseUrl).toBe('http://127.0.0.1:4173/youtube/v3');
  });

  it('rejects a non-official production web YouTube API base URL without printing the key', () => {
    const youtubeApiKey = 'production-web-youtube-secret-marker';

    const error = captureError(() =>
      loadConfig('web', {
        ...productionWeb,
        YOUTUBE_API_KEY: youtubeApiKey,
        YOUTUBE_API_BASE_URL: 'https://youtube.internal.example/v3',
      }),
    );

    expect(error.message).toContain('YOUTUBE_API_BASE_URL');
    expect(error.message).not.toContain(youtubeApiKey);
    expect(error.message).not.toContain('youtube.internal.example');
  });
});

describe('YouTube API boundary configuration', () => {
  const productionSyncEnvironment: Record<string, string | undefined> = {
    NODE_ENV: 'production',
    DATABASE_URL: productionDatabaseUrl,
    DATABASE_SSL: 'require',
    YOUTUBE_API_KEY: 'youtube-production-key',
  };

  it('defaults the YouTube API base URL to the official endpoint', () => {
    const config = loadConfig('sync', {
      NODE_ENV: 'development',
      YOUTUBE_API_KEY: 'youtube-key',
    });

    expect((config as { youtubeApiBaseUrl?: string }).youtubeApiBaseUrl).toBe(
      'https://www.googleapis.com/youtube/v3',
    );
  });

  it('accepts a local YouTube API base URL in test', () => {
    const config = loadConfig('sync', {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgres://freeflow:freeflow@127.0.0.1:5432/freeflow_test',
      YOUTUBE_API_KEY: 'youtube-key',
      YOUTUBE_API_BASE_URL: 'http://127.0.0.1:4173/youtube/v3',
    });

    expect((config as { youtubeApiBaseUrl?: string }).youtubeApiBaseUrl).toBe(
      'http://127.0.0.1:4173/youtube/v3',
    );
  });

  it('accepts the official YouTube API base URL in production', () => {
    const config = loadConfig('sync', {
      ...productionSyncEnvironment,
      YOUTUBE_API_BASE_URL: 'https://www.googleapis.com/youtube/v3',
    });

    expect((config as { youtubeApiBaseUrl?: string }).youtubeApiBaseUrl).toBe(
      'https://www.googleapis.com/youtube/v3',
    );
  });

  it('rejects a non-official YouTube API base URL in production without printing the key', () => {
    const youtubeApiKey = 'production-youtube-secret-marker';

    const error = captureError(() =>
      loadConfig('sync', {
        ...productionSyncEnvironment,
        YOUTUBE_API_KEY: youtubeApiKey,
        YOUTUBE_API_BASE_URL: 'https://youtube.internal.example/v3',
      }),
    );

    expect(error.message).toContain('YOUTUBE_API_BASE_URL');
    expect(error.message).not.toContain(youtubeApiKey);
  });
});
