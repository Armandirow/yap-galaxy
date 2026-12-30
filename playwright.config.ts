import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// The config is evaluated by the runner and each worker; only the first choice reaches the server.
const port = process.env.PORT ?? '8788';
const url = `http://localhost:${port}`;

process.env.E2E_DB_DIR ??= mkdtempSync(join(tmpdir(), 'loom-e2e-'));

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: 90_000,
  use: {
    baseURL: url,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } },
    },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: 'pnpm build && pnpm start',
    url,
    reuseExistingServer: false,
    env: { PORT: port, DB_PATH: join(process.env.E2E_DB_DIR, 'loom.db') },
  },
});
