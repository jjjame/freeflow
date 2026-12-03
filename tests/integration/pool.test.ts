import net, { type Socket } from 'node:net';
import { describe, expect, it } from 'vitest';
import { queryBounded, type PoolConfig } from '../../src/lib/server/db/pool';
import { TEST_DATABASE_URL } from '../fixtures/database';

const unreachableDatabaseUrl = 'postgres://freeflow:freeflow@127.0.0.1:1/freeflow';

function poolConfig(databaseUrl: string): PoolConfig {
  return {
    role: 'jobs',
    databaseUrl,
    databaseSsl: 'disable',
  };
}

async function captureRejection(operation: Promise<unknown>): Promise<Error> {
  try {
    await operation;
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
  throw new Error('Expected the database operation to reject');
}

async function startNonRespondingServer(): Promise<{
  databaseUrl: string;
  close: () => Promise<void>;
}> {
  const sockets = new Set<Socket>();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Expected a TCP server address');
  }
  return {
    databaseUrl: `postgres://freeflow:freeflow@127.0.0.1:${address.port}/freeflow_test`,
    close: async () => {
      for (const socket of sockets) {
        socket.destroy();
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

describe('bounded pool query', () => {
  it('runs a bounded query against the real database', async () => {
    const result = await queryBounded<{ value: number }>(
      poolConfig(TEST_DATABASE_URL),
      'SELECT $1::int AS value',
      [7],
    );

    expect(result.rows).toEqual([{ value: 7 }]);
  });

  it('rejects an unreachable database within the connect timeout', async () => {
    const started = performance.now();
    const error = await captureRejection(
      queryBounded(poolConfig(unreachableDatabaseUrl), 'SELECT 1'),
    );
    const elapsed = performance.now() - started;

    expect(error.message).not.toBe('not implemented');
    expect(error.message).toMatch(/ECONNREFUSED|connect|timeout/i);
    expect(elapsed).toBeLessThan(6000);
  });

  it(
    'rejects a non-handshaking TCP endpoint within the connect timeout',
    async () => {
      const server = await startNonRespondingServer();
      try {
        const started = performance.now();
        const error = await captureRejection(
          queryBounded(poolConfig(server.databaseUrl), 'SELECT 1'),
        );
        const elapsed = performance.now() - started;

        expect(error.message).not.toBe('not implemented');
        expect(error.message).toMatch(/timeout|connect/i);
        expect(elapsed).toBeGreaterThan(1000);
        expect(elapsed).toBeLessThan(7000);
      } finally {
        await server.close();
      }
    },
    15000,
  );
});
