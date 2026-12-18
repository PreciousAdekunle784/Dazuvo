import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests run against the local Supabase stack (npm run db:start)
 * and its Mailpit inbox, so every email link is the real one. Tests change
 * the shared registration policy, so they run one at a time.
 */
export default defineConfig({
  testDir: 'tests/e2e',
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
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:3000/login',
    reuseExistingServer: true,
    timeout: 120_000,
    env: { DAZUVO_DISABLE_RATE_LIMIT: 'true', DAZUVO_TEST_AI: 'true', AI_PROVIDER: 'test' },
  },
});
