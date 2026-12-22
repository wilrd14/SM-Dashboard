import postgres from 'postgres';
import { vi } from 'vitest';

import { getEnv, loadEnv } from '@/shared/config/env';
import { encryptSecret } from '@/shared/lib/crypto';

for (const file of ['.env', '.env.local']) {
  try {
    process.loadEnvFile(file);
  } catch {
    // Optional local env files.
  }
}

// These suites generate volume and break things on purpose: never fall back to the dev database.
const { DATABASE_URL_TEST, CRON_SECRET } = loadEnv();
if (!DATABASE_URL_TEST) {
  throw new Error('DATABASE_URL_TEST is required for the robustness tests');
}
export const databaseUrl = DATABASE_URL_TEST;
export const cronSecret = CRON_SECRET;
// Must run before `@/db/client` is imported, so test files import `src` modules dynamically.
process.env.DATABASE_URL = databaseUrl;
process.env.AUTH_MODE = 'local';
process.env.ENABLE_MOCK_PROVIDER = 'true';

export const client = postgres(databaseUrl, { max: 1 });

/** Makes `email` the owner the app sees, which is how the session user is decided (ADR-008). */
export function actAs(email: string): void {
  getEnv().OWNER_EMAIL = email;
}

export async function createUser(id: string): Promise<string> {
  const email = `${id}@example.com`;
  await client`delete from "user" where id = ${id} or email = ${email}`;
  await client`insert into "user" (id, name, email) values (${id}, ${id}, ${email})`;
  return email;
}

export async function deleteUsers(...ids: string[]): Promise<void> {
  await client`delete from "user" where id = any(${ids})`;
}

type AccountOptions = { lastSyncedAt?: Date; accessToken?: string; refreshToken?: string };

/** Inserts an active mock account whose first sync is due unless `lastSyncedAt` is recent. */
export async function createAccount(
  userId: string,
  handle: string,
  options: AccountOptions = {},
): Promise<string> {
  const [row] = await client<{ id: string }[]>`
    insert into social_account
      (user_id, platform, external_id, handle, display_name, profile_url, access_token_enc,
       refresh_token_enc, last_synced_at)
    values
      (${userId}, 'mock', ${`mock-${handle}`}, ${handle}, ${handle},
       ${`https://example.com/mock/${handle}`},
       ${encryptSecret(options.accessToken ?? `mock-access-${handle}`)},
       ${options.refreshToken ? encryptSecret(options.refreshToken) : null},
       ${options.lastSyncedAt ?? null})
    returning id`;
  if (!row) throw new Error('Account not inserted');
  return row.id;
}

export async function syncRuns(accountId: string) {
  return client<{ status: string; error_code: string | null; error_message: string | null }[]>`
    select status, error_code, error_message from sync_run
    where social_account_id = ${accountId} order by started_at`;
}

/** Runs `action` and returns everything it wrote to stdout, stderr and the console. */
export async function captureLogs(action: () => Promise<unknown>): Promise<string> {
  const chunks: string[] = [];
  const streams = [process.stdout, process.stderr].map((stream) =>
    vi.spyOn(stream, 'write').mockImplementation((chunk) => {
      chunks.push(String(chunk));
      return true;
    }),
  );
  const consoles = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation((...args) => {
      chunks.push(args.map(String).join(' '));
    }),
  );
  try {
    await action();
  } finally {
    [...streams, ...consoles].forEach((spy) => spy.mockRestore());
  }
  return chunks.join('\n');
}
