import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// The config is evaluated by the runner and each worker; only the first choice reaches the server.
process.env.E2E_DB_DIR ??= mkdtempSync(join(tmpdir(), 'loom-e2e-'));

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: 90_000,
  use: {
    baseURL: 'http://localhost:8788',
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'pnpm build && pnpm start',
    url: 'http://localhost:8788',
    reuseExistingServer: false,
    env: { PORT: '8788', DB_PATH: join(process.env.E2E_DB_DIR, 'loom.db') },
  },
});
