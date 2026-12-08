import { defineConfig, devices } from '@playwright/test';
import { TEST_DATABASE_URL } from './tests/fixtures/database';

process.env.BETTER_AUTH_SECRET ??= 'freeflow-e2e-better-auth-secret';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: ['**/review.spec.ts'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'firefox',
      testIgnore: ['**/review.spec.ts'],
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'webkit',
      testIgnore: ['**/review.spec.ts'],
      use: { ...devices['Desktop Safari'] },
    },
    {
      name: 'review-chromium',
      testMatch: ['**/review.spec.ts'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'review-firefox',
      testMatch: ['**/review.spec.ts'],
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'review-webkit',
      testMatch: ['**/review.spec.ts'],
      use: { ...devices['Desktop Safari'] },
    },
  ],
  webServer: {
    command: 'npm run db:migrate && npm run db:seed && npm run start',
    url: 'http://127.0.0.1:4173/health/live',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: TEST_DATABASE_URL,
      BETTER_AUTH_SECRET: 'freeflow-e2e-better-auth-secret',
      ORIGIN: 'http://127.0.0.1:4173',
      PORT: '4173',
      SENTRY_DSN: 'http://public@192.0.2.1:9000/1',
      SENTRY_ENVIRONMENT: 'test',
      YOUTUBE_SOURCE_CHECK_FIXTURES: JSON.stringify({
        'e2e-source-check-withdraw': ['unavailable', 'unavailable', 'unavailable'],
        'e2e-source-check-restore': ['available', 'available', 'available'],
        'e2e-source-check-fail': ['error', 'error', 'error'],
      }),
    },
  },
});
