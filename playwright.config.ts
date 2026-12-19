import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests run against the local Supabase stack (npm run db:start)
 * and its Mailpit inbox, so every email link is the real one. Tests change
 * the shared registration policy, so they run one at a time.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
    trace: 'off',
    viewport: { width: 1440, height: 900 },
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        // Voice tests use a generated microphone and play spoken replies without a click first.
        launchOptions: { args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream'] },
      },
    },
  ],
  webServer: [
    {
      // Stand-in for DAZUVO's own model server (not AI): same HTTP API, labelled replies.
      command: 'node tests/mock-model-server.mjs',
      url: 'http://127.0.0.1:4010/health',
      reuseExistingServer: true,
      timeout: 10_000,
    },
    {
      // A second, labelled instance: a provider registered in the database (routing and failover tests).
      command: 'node tests/mock-model-server.mjs',
      url: 'http://127.0.0.1:4012/health',
      reuseExistingServer: true,
      timeout: 10_000,
      env: { MOCK_MODEL_PORT: '4012', MOCK_SERVER_LABEL: 'second' },
    },
    {
      command: 'npm run dev',
      url: 'http://localhost:3000/login',
      reuseExistingServer: true,
      timeout: 120_000,
      env: {
        DAZUVO_DISABLE_RATE_LIMIT: 'true',
        DAZUVO_TEST_AI: 'true',
        DAZUVO_AI_BASE_URL: 'http://127.0.0.1:4010/v1',
        DAZUVO_AI_API_KEY: 'test-key',
        // Test-only pepper for hashing developer API keys. Never use this value anywhere else.
        DAZUVO_API_KEY_PEPPER: 'e2e-only-pepper-0123456789abcdef0123456789',
        // Key for providers registered by the routing tests (the mock servers' key).
        DAZUVO_PROVIDER_KEY_MOCK: 'test-key',
        // Provider changes made by tests apply to the next request.
        DAZUVO_PROVIDER_CACHE_MS: '0',
        // Test-only secret for the scheduled health poll. Never use this value anywhere else.
        DAZUVO_CRON_SECRET: 'e2e-only-cron-secret-0123456789abcdef0123',
        // Background jobs retry and check on model servers quickly, so the video tests don't wait.
        DAZUVO_JOB_BACKOFF_MS: '200',
        DAZUVO_JOB_POLL_MS: '200',
      },
    },
  ],
});
