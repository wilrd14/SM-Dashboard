import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { defineConfig, devices } from '@playwright/test';

import { E2E_OWNER_EMAIL, e2eDatabaseUrl } from './tests/e2e/support/e2e-database';

function loadEnvFile(fileName: string): void {
  const filePath = path.resolve(process.cwd(), fileName);
  if (!existsSync(filePath)) {
    return;
  }

  for (const rawLine of readFileSync(filePath, 'utf8').split('\n')) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith('#')) {
      continue;
    }

    const separatorIndex = line.indexOf('=');
    if (separatorIndex <= 0) {
      continue;
    }

    const key = line.slice(0, separatorIndex).trim();
    const value = line.slice(separatorIndex + 1).trim();
    process.env[key] ??= value;
  }
}

loadEnvFile('.env');
loadEnvFile('.env.local');

const baseURL = process.env.APP_URL ?? 'http://localhost:3000';
// The tests wipe data, so neither they nor the server may use the development database.
process.env.DATABASE_URL = e2eDatabaseUrl();

export default defineConfig({
  testDir: './tests/e2e',
  // One server with one owner and one database: tests in parallel would see each other's data.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: 'list',
  // The dev server compiles each route on its first visit.
  timeout: 90_000,
  expect: { timeout: 15_000, toPass: { timeout: 30_000 } },
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },
  ],
  webServer: {
    command: 'node tests/e2e/support/prepare-database.ts && npm run dev',
    url: `${baseURL}/dashboard`,
    // A server that is already running may use the development database.
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      NODE_ENV: 'development',
      PORT: new URL(baseURL).port || '3000',
      // The e2e server skips Cloudflare Access; local mode is refused in production builds.
      AUTH_MODE: 'local',
      OWNER_EMAIL: E2E_OWNER_EMAIL,
      ENABLE_MOCK_PROVIDER: 'true',
      // Empty means "not configured": these tests can never reach a real network.
      META_APP_ID: '',
      X_CLIENT_ID: '',
      LINKEDIN_CLIENT_ID: '',
      TIKTOK_CLIENT_KEY: '',
      GOOGLE_CLIENT_ID: '',
    },
  },
});
