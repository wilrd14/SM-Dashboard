import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { defineConfig, devices } from '@playwright/test';

import {
  createTestSigner,
  signAccessToken,
  TEST_AUDIENCE,
  TEST_TEAM_DOMAIN,
} from '../../../src/modules/auth/__fixtures__/access-token';
import baseConfig from '../../../playwright.config';

// RNF-06, on a production build: npx playwright test -c tests/e2e/performance
// Production refuses AUTH_MODE=local, so requests carry an Access token signed with a test key.
const root = path.resolve(import.meta.dirname, '../../..');

// The workers load this file again; the environment keeps the key the server was started with.
if (!process.env.E2E_ACCESS_TOKEN) {
  const signer = createTestSigner();
  process.env.E2E_ACCESS_JWK = JSON.stringify(signer.jwk);
  process.env.E2E_ACCESS_TOKEN = signAccessToken(signer.privateKey);
}

const baseServer = Array.isArray(baseConfig.webServer)
  ? baseConfig.webServer[0]
  : baseConfig.webServer;
if (!baseServer) throw new Error('The base config has no web server');

export default defineConfig({
  ...baseConfig,
  testDir: '.',
  testMatch: '*.perf.ts',
  use: {
    ...baseConfig.use,
    extraHTTPHeaders: { 'cf-access-jwt-assertion': process.env.E2E_ACCESS_TOKEN },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // The readiness check has no Access token: its 401 already means that the server is up.
    ...baseServer,
    cwd: root,
    command:
      'node tests/e2e/support/prepare-database.ts && npm run build && node node_modules/next/dist/bin/next start',
    timeout: 300_000,
    env: {
      ...baseServer.env,
      NODE_ENV: 'production',
      AUTH_MODE: 'cloudflare-access',
      CF_ACCESS_TEAM_DOMAIN: TEST_TEAM_DOMAIN,
      CF_ACCESS_AUD: TEST_AUDIENCE,
      NODE_OPTIONS: `--import ${pathToFileURL(path.join(root, 'tests/e2e/support/fake-access-certs.mjs'))}`,
    },
  },
});
