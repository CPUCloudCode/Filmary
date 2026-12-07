import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';
if (existsSync('.env')) process.loadEnvFile('.env');
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: process.env.APP_ORIGIN ?? 'http://localhost:4180',
    // Keep requests and traces for the online journeys under Playwright's control.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    locale: 'de-DE',
  },
  reporter: [['list'], ['html', { open: 'never' }]],
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
