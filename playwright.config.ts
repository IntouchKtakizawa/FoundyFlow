import { defineConfig, devices } from '@playwright/test';

// Headless only. E2E runs against the production build served by `vite preview`
// in local mode (no Firebase config), so it never touches a real backend.
const PORT = Number(process.env.E2E_PORT ?? 4317);
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PORT}/FoundyFlow/`,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    timezoneId: 'Asia/Bangkok',
    locale: 'en-US',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], headless: true, channel: process.env.PW_CHANNEL } },
    { name: 'mobile', use: { ...devices['Pixel 7'], headless: true, channel: process.env.PW_CHANNEL } },
  ],
  webServer: {
    command: `npx vite build --mode e2e && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/FoundyFlow/`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
