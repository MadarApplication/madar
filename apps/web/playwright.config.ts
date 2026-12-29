import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results/browser',
  // Login tests share one database and its hourly code limits. They are in one file, which runs in
  // order. The design pages need no database and run beside it.
  workers: process.env.CI ? 2 : 3,
  timeout: 30_000,
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4300',
    locale: 'ar-EG',
    trace: 'retain-on-failure',
    // A page half-way through fading in would fail the contrast checks. One test turns motion on.
    contextOptions: { reducedMotion: 'reduce' },
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 860 } },
    },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, grep: /@layout/ },
  ],
  webServer: {
    command: 'node e2e/serve.ts',
    url: 'http://localhost:4300/login',
    timeout: 60_000,
    // Always a fresh database: these tests enrol authenticators, which can be done only once.
    reuseExistingServer: false,
  },
});
