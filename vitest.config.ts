import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const libDirectory = fileURLToPath(new URL('./src/lib', import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      $lib: libDirectory,
    },
  },
  test: {
    workspace: [
      {
        test: {
          name: 'unit',
          include: ['src/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.ts'],
          env: {
            NODE_ENV: 'test',
            BETTER_AUTH_SECRET: 'freeflow-integration-better-auth-secret',
          },
          fileParallelism: false,
          maxWorkers: 1,
          globalSetup: ['./tests/integration/global-setup.ts'],
          setupFiles: ['./tests/integration/setup.ts'],
          hookTimeout: 60_000,
          testTimeout: 20_000,
        },
      },
    ],
  },
});
