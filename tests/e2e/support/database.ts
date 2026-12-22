import { randomUUID } from 'node:crypto';

import postgres from 'postgres';

import { encryptSecret } from '@/shared/lib/crypto';

import { E2E_OWNER_EMAIL, e2eDatabaseUrl, isE2eDatabase } from './e2e-database';

const DAY_MS = 86_400_000;

export const sql = postgres(e2eDatabaseUrl(), { max: 2 });

export function daysAgo(days: number): Date {
  return new Date(Date.now() - days * DAY_MS);
}

/** Deletes every user and, by cascade, all app data. Refuses any database that is not an e2e one. */
export async function resetDatabase(): Promise<void> {
  const [row] = await sql<{ name: string }[]>`select current_database() as name`;
  if (!row || !isE2eDatabase(row.name)) {
    throw new Error(`Refusing to wipe "${row?.name}": it is not an e2e database`);
  }
  await sql`delete from "user"`;
}

async function ensureUser(email: string): Promise<string> {
  await sql`
    insert into "user" (id, name, email, email_verified)
    values (${randomUUID()}, ${email}, ${email}, true)
    on conflict (email) do nothing`;
  const [row] = await sql<{ id: string }[]>`select id from "user" where email = ${email}`;
  if (!row) throw new Error('Test user could not be created');
  return row.id;
}

type AccountInput = {
  platform?: string;
  handle?: string;
  displayName?: string;
  /** The mock network rejects the sync when the token contains `fail`, `fail-temp` or `fail-auth`. */
  accessToken?: string;
  /** Null: never synced, so the cron picks it up. */
  lastSyncedAt?: Date | null;
  ownerEmail?: string;
};

/** An active account; the defaults are the profile the mock network returns when connecting. */
export async function createAccount(input: AccountInput = {}): Promise<string> {
  const { platform = 'mock', handle = 'demo', lastSyncedAt = new Date() } = input;
  const userId = await ensureUser(input.ownerEmail ?? E2E_OWNER_EMAIL);
  const [row] = await sql<{ id: string }[]>`
    insert into social_account ${sql({
      user_id: userId,
      platform,
      external_id: `${platform}-${handle}`,
      handle,
      display_name: input.displayName ?? `Cuenta ${platform} ${handle}`,
      profile_url: `https://example.com/${platform}/${handle}`,
      access_token_enc: encryptSecret(input.accessToken ?? `token-${handle}`),
      last_synced_at: lastSyncedAt,
    })} returning id`;
  if (!row) throw new Error('Test account could not be created');
  return row.id;
}

export type DayMetrics = {
  followers: number | null;
  impressions: number | null;
  reach: number | null;
  engagements: number | null;
};

/** One row per day for the last `days` days, today included. */
export async function addDailyMetrics(
  accountId: string,
  days: number,
  metricsFor: (daysBack: number) => DayMetrics,
): Promise<void> {
  const rows = Array.from({ length: days }, (_, daysBack) => ({
    social_account_id: accountId,
    date: daysAgo(daysBack).toISOString().slice(0, 10),
    ...metricsFor(daysBack),
  }));
  await sql`insert into account_metric_daily ${sql(rows)}`;
}

type PostInput = {
  caption: string;
  publishedAt: Date;
  impressions?: number | null;
  reach?: number | null;
  engagements: number | null;
};

/** Published posts with one metrics snapshot each. */
export async function addPosts(accountId: string, posts: PostInput[]): Promise<void> {
  const rows = posts.map((post) => ({ ...post, id: randomUUID() }));
  await sql`insert into external_post ${sql(
    rows.map((post) => ({
      id: post.id,
      social_account_id: accountId,
      external_id: post.id,
      published_at: post.publishedAt,
      caption: post.caption,
      permalink: `https://example.com/posts/${encodeURIComponent(post.caption)}`,
      media_type: 'text',
    })),
  )}`;
  await sql`insert into post_metric_snapshot ${sql(
    rows.map((post) => ({
      external_post_id: post.id,
      captured_at: new Date(),
      impressions: post.impressions ?? null,
      reach: post.reach ?? null,
      engagements: post.engagements,
    })),
  )}`;
}
