import { defineConfig, devices } from '@playwright/test';

// The built site, served the way it is deployed: run `npm run build` first, with the same BASE_PATH.
const port = Number(process.env.UI_PORT ?? 4318);
const base = (process.env.BASE_PATH ?? '').replace(/^\/+|\/+$/g, '');
const baseURL = `http://127.0.0.1:${port}${base ? `/${base}` : ''}/`;

export default defineConfig({
  testDir: 'tests/ui',
  testMatch: '**/*.ui.ts',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: { ...devices['Desktop Chrome'], baseURL, trace: 'retain-on-failure' },
  webServer: {
    command: 'node tests/ui/serve.ts',
    url: baseURL,
    env: { UI_PORT: String(port) },
    reuseExistingServer: true,
  },
});
