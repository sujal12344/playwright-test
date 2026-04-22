import { defineConfig, devices } from '@playwright/test';
import { config } from 'dotenv';
config({ path: '.env.test' });

const skipWebServer = ['1', 'true', 'yes'].includes(
  (process.env.PLAYWRIGHT_SKIP_WEBSERVER ?? '').toLowerCase()
);

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 90_000,
  reporter: [
    ['html', { outputFolder: 'playwright-report' }],
    ['json', { outputFile: 'test-results/results.json' }],
  ],
  use: {
    baseURL: process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000',
    trace: 'on-first-retry',
    video: 'on',
    screenshot: 'only-on-failure',
  },
  projects: [
    // Auth setup — runs first, produces session files
    { name: 'setup-analyst',   testDir: './setup', testMatch: /auth\.setup\.analyst\.ts/ },
    { name: 'setup-engineer',  testDir: './setup', testMatch: /auth\.setup\.engineer\.ts/ },
    { name: 'setup-executive', testDir: './setup', testMatch: /auth\.setup\.executive\.ts/ },

    // Main test suite — depends on all three auth projects
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // Default session: analyst; multi-role tests open their own contexts explicitly
        storageState: '.auth/analyst.json',
      },
      dependencies: ['setup-analyst', 'setup-engineer', 'setup-executive'],
    },
  ],
  outputDir: 'test-results',
  // Only start a local webServer if PLAYWRIGHT_SKIP_WEBSERVER is NOT true.
  // When running standalone against a deployed URL, this section is ignored.
  ...(!skipWebServer && {
    webServer: {
      command: 'npm run dev',
      url: 'http://localhost:3000',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      // If you are using this as a standalone folder, ensure the parent directory
      // containing the 'app' code exists. Otherwise, set PLAYWRIGHT_SKIP_WEBSERVER=true.
      cwd: '..',
    },
  }),
});
