// End-to-end tests for the store and admin panel.
// Run with the site and API already started (npm run dev:server + npm run dev:client):
//   npm run test:e2e            headless
//   npm run test:e2e:ui         Playwright's interactive UI
// Uses the Edge browser installed on Windows (no download). On a machine without Edge set
// E2E_BROWSER_CHANNEL=chrome, or run `npx playwright install chromium` and set it to "chromium".
import { defineConfig, devices } from '@playwright/test';

const channel = process.env.E2E_BROWSER_CHANNEL || 'msedge';
const browser = channel === 'chromium' ? {} : { channel };

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 8_000 },
  fullyParallel: true,
  retries: process.env.CI ? 2 : 0,
  reporter: [['list'], ['html', { outputFolder: 'e2e-report', open: 'never' }]],
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], ...browser }, testIgnore: /mobile\.spec\.js/ },
    { name: 'mobile', use: { ...devices['Pixel 7'], ...browser }, testMatch: /mobile\.spec\.js/ },
  ],
});
