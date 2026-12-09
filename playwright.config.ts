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
      YOUTUBE_CHANNEL_LOOKUP_FIXTURES: JSON.stringify({
        'handle:e2e-resolved': {
          status: 'resolved',
          candidates: [
            {
              channelId: 'UCe2eResolvedChannel0001',
              displayName: 'Resolved Fixture Channel',
              handle: 'e2e-resolved',
            },
          ],
        },
        'handle:e2e-custom': { status: 'no_match' },
        'username:e2e-custom': {
          status: 'resolved',
          candidates: [
            {
              channelId: 'UCe2eCustomChannel000001',
              displayName: 'Custom Fixture Channel',
              handle: null,
            },
          ],
        },
        'username:e2e-username': {
          status: 'resolved',
          candidates: [
            {
              channelId: 'UCe2eUsernameChannel0001',
              displayName: 'Username Fixture Channel',
              handle: null,
            },
          ],
        },
        'handle:e2e-none': { status: 'no_match' },
        'username:e2e-none': { status: 'no_match' },
        'handle:e2e-failed': { status: 'unavailable', reason: 'request_failed' },
        'handle:e2e-malformed': { status: 'unavailable', reason: 'invalid_response' },
        'handle:e2e-multi': {
          status: 'resolved',
          candidates: [
            {
              channelId: 'UCe2eMultiFirstChannel01',
              displayName: '<img src=x onerror="alert(\'candidate\')"> First Candidate',
              handle: 'e2e-multi',
            },
            {
              channelId: 'UCe2eMultiSecondChannel1',
              displayName: 'Second Candidate',
              handle: 'e2e-multi',
            },
          ],
        },
        'handle:e2e-encoded': {
          status: 'resolved',
          candidates: [
            {
              channelId: 'UCe2eEncodedChannel00001',
              displayName: '<img src=x onerror="alert(\'encoded\')"> Encoded Fixture',
              handle: 'e2e-encoded',
            },
          ],
        },
      }),
    },
  },
});
