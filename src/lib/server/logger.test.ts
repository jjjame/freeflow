import { describe, expect, it, vi } from 'vitest';
import { createLogger } from './logger';

function collectRecords(): {
  records: Record<string, unknown>[];
  sink: (record: Record<string, unknown>) => void;
} {
  const records: Record<string, unknown>[] = [];
  return {
    records,
    sink: (record) => {
      records.push(record);
    },
  };
}

describe('structured logger', () => {
  it('writes a record with the documented shape', () => {
    const { records, sink } = collectRecords();
    const logger = createLogger({ role: 'web', identifier: 'request-123', sink });

    logger.info('catalog.loaded', { route: '/routines' });

    expect(records).toHaveLength(1);
    const [record] = records;
    expect(record).toMatchObject({
      level: 'info',
      event: 'catalog.loaded',
      role: 'web',
      identifier: 'request-123',
    });
    expect(typeof record.timestamp).toBe('string');
    expect(Number.isNaN(Date.parse(record.timestamp as string))).toBe(false);
  });

  it('writes a sanitised error name and message', () => {
    const { records, sink } = collectRecords();
    const logger = createLogger({ role: 'migrate', identifier: 'run-456', sink });
    const error = new Error(
      'connect failed for postgres://freeflow:error-secret-marker@db.internal:5432/freeflow',
    );
    error.name = 'DatabaseConnectionError';
    const databaseUrl = 'postgres://freeflow:error-field-secret-marker@db.internal:5432/freeflow';

    logger.error('database.connect.failed', error, {
      databaseUrl,
      password: 'error-password-marker',
    });

    expect(records).toHaveLength(1);
    const [record] = records;
    expect(record).toMatchObject({
      level: 'error',
      event: 'database.connect.failed',
      role: 'migrate',
      identifier: 'run-456',
      error: { name: 'DatabaseConnectionError' },
    });
    const serialised = JSON.stringify(record);
    expect(serialised).not.toContain('error-secret-marker');
    expect(serialised).not.toContain('error-field-secret-marker');
    expect(serialised).not.toContain('error-password-marker');
    expect(serialised).not.toContain('postgres://');
  });

  it('drops or redacts sensitive field values', () => {
    const { records, sink } = collectRecords();
    const logger = createLogger({ role: 'web', identifier: 'request-789', sink });
    const databaseUrl = 'postgres://freeflow:field-secret-marker@db.internal:5432/freeflow';

    logger.info('configuration.loaded', {
      databaseUrl,
      password: 'password-marker',
      secret: 'secret-marker',
      token: 'token-marker',
      sql: 'SELECT * FROM private_table',
      params: ['param-marker'],
      preferences: { theme: 'preference-marker' },
      favourites: ['favourite-marker'],
      content: 'admin-content-marker',
      nested: {
        databaseUrl,
        password: 'nested-password-marker',
        sql: 'SELECT nested_private_table',
        params: ['nested-param-marker'],
      },
      payload: {
        context: {
          databaseUrl,
        },
      },
    });

    expect(records).toHaveLength(1);
    const serialised = JSON.stringify(records[0]);
    for (const forbidden of [
      'field-secret-marker',
      'password-marker',
      'secret-marker',
      'token-marker',
      'SELECT * FROM private_table',
      'param-marker',
      'preference-marker',
      'favourite-marker',
      'admin-content-marker',
      'nested-password-marker',
      'SELECT nested_private_table',
      'nested-param-marker',
    ]) {
      expect(serialised).not.toContain(forbidden);
    }
  });

  it('does not await non-blocking sink delivery', async () => {
    const sink = vi.fn(() => new Promise<void>(() => {}));
    const logger = createLogger({ role: 'jobs', identifier: 'run-999', sink });

    const started = performance.now();
    const result = logger.info('job.started', { job: 'youtube-sync' });
    const elapsed = performance.now() - started;

    expect(result).toBeUndefined();
    expect(elapsed).toBeLessThan(500);
    await Promise.resolve();
    expect(sink).toHaveBeenCalledTimes(1);
  });
});

describe('import log redaction', () => {
  it('never writes titles, descriptions, API keys or raw payloads', () => {
    const { records, sink } = collectRecords();
    const logger = createLogger({ role: 'sync', identifier: 'run-import-1', sink });

    logger.info('youtube.import.item', {
      youtubeApiKey: 'youtube-key-marker',
      apiKey: 'api-key-marker',
      title: 'title-marker',
      description: 'description-marker',
      payload: { raw: 'payload-marker' },
      nested: {
        title: 'nested-title-marker',
        metadata: { description: 'nested-description-marker' },
      },
    });

    const serialised = JSON.stringify(records);
    for (const marker of [
      'youtube-key-marker',
      'api-key-marker',
      'title-marker',
      'description-marker',
      'payload-marker',
      'nested-title-marker',
      'nested-description-marker',
    ]) {
      expect(serialised).not.toContain(marker);
    }
  });
});
