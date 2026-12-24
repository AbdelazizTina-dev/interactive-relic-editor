import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/browser',
  outputDir: 'test-results',
  workers: process.env.CI ? 2 : undefined,
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: 'http://127.0.0.1:4187',
    trace: 'retain-on-failure',
    // Tests are returning visitors, so the first-visit guide stays away. guide.spec.ts starts without this.
    storageState: { cookies: [], origins: [{ origin: 'http://127.0.0.1:4187', localStorage: [{ name: 'relic-editor.guide', value: 'done' }] }] },
  },
  // Serves dist the way Cloudflare Pages does, headers included.
  webServer: { command: 'node tests/browser/serve.mjs 4187', url: 'http://127.0.0.1:4187', reuseExistingServer: false },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1920, height: 1080 } } },
    { name: 'phone', use: { ...devices['Pixel 7'] }, grep: /@touch/ },
  ],
})
