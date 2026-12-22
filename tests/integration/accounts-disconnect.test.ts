import postgres from 'postgres';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadEnv } from '@/shared/config/env';

for (const file of ['.env', '.env.local']) {
  try {
    process.loadEnvFile(file);
  } catch {
    // Optional local env files.
  }
}

const OWNER = 'accounts-disconnect@example.com';
const OTHER_ID = 'accounts-disconnect-other';
const env = loadEnv();
const databaseUrl = env.DATABASE_URL_TEST ?? env.DATABASE_URL;
process.env.DATABASE_URL = databaseUrl;
process.env.AUTH_MODE = 'local';
process.env.OWNER_EMAIL = OWNER;
process.env.ENABLE_MOCK_PROVIDER = 'true';

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const { disconnectAccountAction } = await import('@/modules/accounts/actions');
const { encryptTokens, getValidTokens, markNeedsReauth } =
  await import('@/modules/accounts/service');
const { upsertConnectedAccount } = await import('@/modules/accounts/repository');
const { ensureOwnerUser } = await import('@/modules/auth/repository');
const { mockProvider } = await import('@/modules/providers/mock');
const { ProviderError } = await import('@/modules/providers/types');

const client = postgres(databaseUrl, { max: 1 });

async function createAccount(userId: string, handle: string, expiresAt?: Date) {
  return upsertConnectedAccount({
    userId,
    platform: 'mock',
    profile: {
      externalId: `mock-${handle}`,
      handle,
      displayName: handle,
      profileUrl: `https://example.com/mock/${handle}`,
    },
    tokens: encryptTokens({
      accessToken: `mock-access-${handle}`,
      refreshToken: `mock-refresh-${handle}`,
      expiresAt,
      scopes: ['metrics.read'],
    }),
  });
}

async function addSyncedData(accountId: string) {
  await client`insert into account_metric_daily (social_account_id, date, followers)
    values (${accountId}, '2026-12-01', 10)`;
  const [post] = await client`insert into external_post
      (social_account_id, external_id, published_at, permalink, media_type)
    values (${accountId}, 'post-1', now(), 'https://example.com/p/1', 'text') returning id`;
  await client`insert into post_metric_snapshot (external_post_id, captured_at, likes)
    values (${String(post?.id)}, now(), 3)`;
  await client`insert into sync_run (social_account_id, trigger, status)
    values (${accountId}, 'connect', 'success')`;
}

async function countFor(accountId: string) {
  const [row] = await client`select
      (select count(*)::int from social_account where id = ${accountId}) as accounts,
      (select count(*)::int from account_metric_daily where social_account_id = ${accountId}) as metrics,
      (select count(*)::int from external_post where social_account_id = ${accountId}) as posts,
      (select count(*)::int from post_metric_snapshot s join external_post p on p.id = s.external_post_id
        where p.social_account_id = ${accountId}) as snapshots,
      (select count(*)::int from sync_run where social_account_id = ${accountId}) as runs`;
  return row;
}

let ownerId = '';

beforeEach(async () => {
  vi.restoreAllMocks();
  await client`delete from "user" where email = ${OWNER} or id = ${OTHER_ID}`;
  ownerId = (await ensureOwnerUser(OWNER)).id;
  await client`insert into "user" (id, name, email) values (${OTHER_ID}, 'Other', 'other-disc@example.com')`;
});

afterAll(async () => {
  await client`delete from "user" where email = ${OWNER} or id = ${OTHER_ID}`;
  await client.end();
});

describe('disconnectAccount action', () => {
  it('deletes the account, its tokens, metrics, posts, snapshots and sync runs', async () => {
    const accountId = await createAccount(ownerId, 'demo');
    await addSyncedData(accountId);
    expect(await countFor(accountId)).toEqual({
      accounts: 1,
      metrics: 1,
      posts: 1,
      snapshots: 1,
      runs: 1,
    });

    await expect(disconnectAccountAction({ accountId })).resolves.toEqual({
      ok: true,
      data: undefined,
    });
    expect(await countFor(accountId)).toEqual({
      accounts: 0,
      metrics: 0,
      posts: 0,
      snapshots: 0,
      runs: 0,
    });
  });

  it("answers NOT_FOUND for another user's account and leaves it untouched", async () => {
    const accountId = await createAccount(OTHER_ID, 'foreign');
    const result = await disconnectAccountAction({ accountId });
    expect(result).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect((await countFor(accountId))?.accounts).toBe(1);
  });

  it('answers VALIDATION for an invalid id', async () => {
    const result = await disconnectAccountAction({ accountId: 'nope' });
    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  });
});

describe('token renewal and reauth', () => {
  it('renews tokens that expire within 5 minutes and stores them', async () => {
    const accountId = await createAccount(ownerId, 'renew', new Date(Date.now() + 60_000));
    const result = await getValidTokens(accountId);
    expect(result.ok).toBe(true);
    const [row] = await client`select token_expires_at from social_account where id = ${accountId}`;
    expect(new Date(String(row?.token_expires_at)).getTime()).toBeGreaterThan(
      Date.now() + 5 * 60_000,
    );
  });

  it('marks the account needs_reauth and notifies once when renewal fails with auth', async () => {
    const accountId = await createAccount(ownerId, 'revoked', new Date(Date.now() - 1000));
    vi.spyOn(mockProvider, 'refreshTokens').mockRejectedValue(new ProviderError('auth', 'revoked'));

    const result = await getValidTokens(accountId);
    await markNeedsReauth(accountId, 'again', 'mock-access-revoked');

    expect(result).toMatchObject({ ok: false, error: { code: 'PROVIDER_AUTH' } });
    const [account] = await client`select status from social_account where id = ${accountId}`;
    expect(account?.status).toBe('needs_reauth');
    const notes = await client`select type, link from notification where user_id = ${ownerId}`;
    expect(notes).toEqual([{ type: 'account_needs_reauth', link: '/accounts' }]);
  });
});
