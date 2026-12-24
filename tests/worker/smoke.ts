// Starts the Worker already built by `npm run build:worker` and checks it before it is published:
// node tests/worker/smoke.ts. It wipes the e2e database that DATABASE_URL points to.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import postgres from 'postgres';

import {
  createTestSigner,
  signAccessToken,
  TEST_AUDIENCE,
  TEST_TEAM_DOMAIN,
} from '../../src/modules/auth/__fixtures__/access-token.ts';
import { E2E_OWNER_EMAIL, e2eDatabaseUrl } from '../e2e/support/e2e-database.ts';

const ROUNDS = 5;
const PORT = process.env.PORT ?? '8787';
const BASE = `http://localhost:${PORT}`;
const databaseUrl = e2eDatabaseUrl();
const sql = postgres(databaseUrl, { max: 1 });
const signer = createTestSigner();
const headers = { 'cf-access-jwt-assertion': signAccessToken(signer.privateKey) };

function check(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function startWorker(directory: string) {
  const envFile = path.join(directory, 'worker.env');
  writeFileSync(
    envFile,
    [
      `APP_URL=${BASE}`,
      'AUTH_MODE=cloudflare-access',
      `CF_ACCESS_TEAM_DOMAIN=${TEST_TEAM_DOMAIN}`,
      `CF_ACCESS_AUD=${TEST_AUDIENCE}`,
      `OWNER_EMAIL=${E2E_OWNER_EMAIL}`,
      `TOKEN_ENCRYPTION_KEY=${randomBytes(32).toString('base64')}`,
      `CRON_SECRET=${randomBytes(32).toString('hex')}`,
      'ENABLE_MOCK_PROVIDER=true',
      `E2E_ACCESS_JWK=${JSON.stringify(signer.jwk)}`,
    ].join('\n'),
  );
  const wrangler = path.resolve('node_modules/wrangler/bin/wrangler.js');
  const options = ['--env-file', envFile, '--port', PORT, '--test-scheduled'];
  return spawn(process.execPath, [wrangler, 'dev', 'tests/worker/entry.js', ...options], {
    stdio: ['ignore', 'pipe', 'inherit'],
    env: {
      ...process.env,
      WRANGLER_SEND_METRICS: 'false',
      CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: databaseUrl,
    },
  });
}

/** Waits for wrangler's own message, so that the first request to the app is one of the checks. */
function waitUntilReady(worker: ReturnType<typeof startWorker>): Promise<void> {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error('The Worker did not start'));
    setTimeout(fail, 90_000).unref();
    worker.once('exit', fail);
    worker.stdout.on('data', (chunk: Buffer) => {
      process.stdout.write(chunk);
      if (chunk.includes('Ready on')) resolve();
    });
  });
}

async function checkPage(url: string, text: string): Promise<void> {
  const response = await fetch(`${BASE}${url}`, { headers });
  const html = await response.text();
  check(response.status === 200, `${url} answered ${response.status}`);
  check(html.includes('</html>') && html.includes(text), `${url} is incomplete`);
  const cache = response.headers.get('cache-control') ?? '';
  check(cache.includes('private') && cache.includes('no-store'), `${url} is cacheable: ${cache}`);
}

/** Connects the demo network through its OAuth flow, which also syncs it. */
async function connectAccount(): Promise<string> {
  const start = await fetch(`${BASE}/api/connect/mock`, { headers, redirect: 'manual' });
  const cookie = start.headers.get('set-cookie')?.split(';')[0] ?? '';
  const callback = start.headers.get('location') ?? '';
  const end = await fetch(callback, { headers: { ...headers, cookie }, redirect: 'manual' });
  const id = new URL(end.headers.get('location') ?? '', BASE).searchParams.get('connected');
  if (!id) throw new Error(`The account was not connected: ${end.headers.get('location')}`);
  return id;
}

async function checkSchedule(): Promise<void> {
  await sql`update social_account set last_synced_at = null`;
  const response = await fetch(`${BASE}/__scheduled?cron=0+*+*+*+*`);
  check(response.ok, `The scheduled event answered ${response.status}`);
  const runs = await sql`select status from sync_run where trigger = 'cron'`;
  check(runs.length === 1 && runs[0]?.status === 'success', 'The scheduled sync did not succeed');
}

async function run(): Promise<void> {
  // Cold and all at once: nothing has reached the app before.
  const empty = ['/dashboard', '/accounts', '/posts', '/settings'];
  await Promise.all(empty.map((url) => checkPage(url, 'SM-Dashboard')));

  const id = await connectAccount();
  const pages: [string, string][] = [
    ['/dashboard', 'Cuenta mock demo'],
    ['/accounts', 'Cuenta mock demo'],
    [`/accounts/${id}`, 'Cuenta mock demo'],
    ['/posts', 'Publicación mock 1'],
    ['/settings', E2E_OWNER_EMAIL],
  ];
  for (let round = 0; round < ROUNDS; round += 1) {
    await Promise.all(pages.map(([url, text]) => checkPage(url, text)));
    for (const [url, text] of pages) await checkPage(url, text);
  }
  for (const [url] of pages) {
    const { status } = await fetch(`${BASE}${url}`);
    check(status === 401, `${url} answered ${status} without a token`);
  }
  await checkSchedule();
}

const directory = mkdtempSync(path.join(tmpdir(), 'sm-dashboard-worker-'));
await sql`delete from "user"`;
const worker = startWorker(directory);
try {
  await waitUntilReady(worker);
  await run();
  process.stdout.write('The Worker passed every check\n');
} finally {
  worker.kill();
  rmSync(directory, { recursive: true });
  await sql.end();
}
