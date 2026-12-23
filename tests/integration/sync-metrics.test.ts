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

const OWNER = 'sync-metrics@example.com';
const env = loadEnv();
const databaseUrl = env.DATABASE_URL_TEST ?? env.DATABASE_URL;
process.env.DATABASE_URL = databaseUrl;
process.env.AUTH_MODE = 'local';
process.env.OWNER_EMAIL = OWNER;
process.env.ENABLE_MOCK_PROVIDER = 'true';

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const { syncAccount, runScheduledSync } = await import('@/modules/metrics/sync-service');
const { syncAccountNow } = await import('@/modules/metrics/actions');
const cronRoute = await import('@/app/api/cron/sync-metrics/route');
const { mockProvider } = await import('@/modules/providers/mock');
const { ensureOwnerUser } = await import('@/modules/auth/repository');
const { encryptSecret } = await import('@/shared/lib/crypto');

const client = postgres(databaseUrl, { max: 1 });

let userId = '';

/** Inserts an active mock account. A handle containing `fail` makes the mock sync fail. */
async function createAccount(handle: string, lastSyncedAt: Date | null = null): Promise<string> {
  const [row] = await client<{ id: string }[]>`
    insert into social_account
      (user_id, platform, external_id, handle, display_name, profile_url, access_token_enc,
       last_synced_at)
    values
      (${userId}, 'mock', ${`mock-${handle}`}, ${handle}, ${handle},
       ${`https://example.com/mock/${handle}`}, ${encryptSecret(`mock-access-${handle}`)},
       ${lastSyncedAt})
    returning id`;
  return String(row?.id);
}

async function counts(accountId: string) {
  const [row] = await client<{ daily: number; posts: number }[]>`
    select
      (select count(*)::int from account_metric_daily where social_account_id = ${accountId}) as daily,
      (select count(*)::int from external_post where social_account_id = ${accountId}) as posts`;
  return row;
}

async function runs(accountId: string) {
  return client<{ status: string; trigger: string; error_code: string | null }[]>`
    select status, trigger, error_code from sync_run
    where social_account_id = ${accountId} order by started_at`;
}

function captureStdout(): { lines: () => string[]; restore: () => void } {
  const chunks: string[] = [];
  const spy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    chunks.push(String(chunk));
    return true;
  });
  return {
    lines: () => chunks.join('').split('\n').filter(Boolean),
    restore: () => spy.mockRestore(),
  };
}

beforeEach(async () => {
  await client`delete from "user" where email = ${OWNER}`;
  userId = (await ensureOwnerUser(OWNER)).id;
});

afterAll(async () => {
  await client`delete from "user" where email = ${OWNER}`;
  await client.end();
});

describe('syncAccount', () => {
  it('fetches 90 days the first time, then 7, and marks the account as synced', async () => {
    const accountId = await createAccount('first');

    const first = await syncAccount(accountId, 'connect');
    expect(first.ok).toBe(true);
    expect((await counts(accountId))?.daily).toBe(90);
    const [account] =
      await client`select last_synced_at from social_account where id = ${accountId}`;
    expect(account?.last_synced_at).toBeInstanceOf(Date);

    await syncAccount(accountId, 'manual');
    expect((await counts(accountId))?.daily).toBe(90);
    expect((await runs(accountId)).map((run) => `${run.trigger}:${run.status}`)).toEqual([
      'connect:success',
      'manual:success',
    ]);
  });

  it('does not duplicate metrics or posts when run twice in a row or concurrently', async () => {
    const accountId = await createAccount('twice');
    await syncAccount(accountId, 'cron');
    const once = await counts(accountId);
    await syncAccount(accountId, 'cron');
    await Promise.all([syncAccount(accountId, 'cron'), syncAccount(accountId, 'cron')]);

    expect(await counts(accountId)).toEqual(once);
    expect(once?.posts).toBeGreaterThan(0);
    const [snapshot] = await client`
      select s.engagements, s.likes, s.comments, s.shares, s.saves
      from post_metric_snapshot s join external_post p on p.id = s.external_post_id
      where p.social_account_id = ${accountId} limit 1`;
    expect(Number(snapshot?.engagements)).toBe(
      Number(snapshot?.likes) +
        Number(snapshot?.comments) +
        Number(snapshot?.shares) +
        Number(snapshot?.saves),
    );
  });

  it('keeps the stored values a later sync no longer brings and replaces the rest', async () => {
    const accountId = await createAccount('partial');
    const date = new Date().toISOString().slice(0, 10);
    const values = { followers: 100, impressions: 50, reach: 40, engagements: 9, profileViews: 3 };
    const fetchDaily = vi.spyOn(mockProvider, 'fetchDailyMetrics');
    const stored = async () => {
      const [row] = await client`
        select followers::int, impressions::int, reach::int, engagements::int,
          profile_views::int as "profileViews"
        from account_metric_daily where social_account_id = ${accountId}`;
      return row;
    };
    const zeros = { followers: 0, impressions: 0, reach: 0, engagements: 0, profileViews: 0 };
    try {
      for (const [sent, expected] of [
        [{ date, ...values }, values],
        [{ date }, values],
        [
          { date, impressions: 70 },
          { ...values, impressions: 70 },
        ],
        [{ date, ...zeros }, zeros],
      ] as const) {
        fetchDaily.mockResolvedValueOnce([sent]);
        expect((await syncAccount(accountId, 'manual')).ok).toBe(true);
        expect(await stored()).toEqual(expected);
      }
    } finally {
      fetchDaily.mockRestore();
    }
  });

  it('keeps the last metrics of a post when the network gives none, and updates the post', async () => {
    const accountId = await createAccount('no-post-metrics');
    const post = (externalId: string, caption: string, metrics: { likes?: number }) => ({
      externalId,
      caption,
      metrics,
      publishedAt: new Date(),
      permalink: `https://example.com/${externalId}`,
      mediaType: 'text' as const,
    });
    const stored = () => client`
      select p.caption, array_agg(s.likes::int order by s.captured_at) as likes
      from external_post p left join post_metric_snapshot s on s.external_post_id = p.id
      where p.social_account_id = ${accountId} group by p.id order by p.external_id`;
    const fetchPosts = vi.spyOn(mockProvider, 'fetchRecentPosts');
    try {
      for (const [sent, expected] of [
        [
          [post('a', 'one', { likes: 3 }), post('b', 'one', { likes: 0 })],
          [
            { caption: 'one', likes: [3] },
            { caption: 'one', likes: [0] },
          ],
        ],
        [
          [post('a', 'two', {}), post('b', 'two', { likes: 5 })],
          [
            { caption: 'two', likes: [3] },
            { caption: 'two', likes: [0, 5] },
          ],
        ],
        [
          [post('a', 'three', {}), post('b', 'three', { likes: undefined })],
          [
            { caption: 'three', likes: [3] },
            { caption: 'three', likes: [0, 5] },
          ],
        ],
      ] as const) {
        fetchPosts.mockResolvedValueOnce([...sent]);
        expect((await syncAccount(accountId, 'manual')).ok).toBe(true);
        expect(await stored()).toEqual(expected);
      }
      // Neither does it lose those of a sync that was cut after storing them.
      await client`update sync_run set status = 'error' where social_account_id = ${accountId}`;
      fetchPosts.mockResolvedValueOnce([post('a', 'four', {})]);
      expect((await syncAccount(accountId, 'manual')).ok).toBe(true);
      expect((await stored())[0]).toEqual({ caption: 'four', likes: [3] });
    } finally {
      fetchPosts.mockRestore();
    }
  });

  it('leaves the run in error and notifies sync_failed on a provider failure', async () => {
    const accountId = await createAccount('broken-fail');
    const result = await syncAccount(accountId, 'cron');

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('PROVIDER_PERMANENT');
    expect(await runs(accountId)).toMatchObject([
      { status: 'error', error_code: 'PROVIDER_PERMANENT' },
    ]);
    const notes = await client`select type, link from notification where user_id = ${userId}`;
    expect(notes).toMatchObject([{ type: 'sync_failed', link: `/accounts/${accountId}` }]);
    const [account] =
      await client`select status, last_synced_at from social_account where id = ${accountId}`;
    expect(account).toMatchObject({ status: 'active', last_synced_at: null });
  });

  it('moves the account to needs_reauth and notifies on a provider auth error', async () => {
    const accountId = await createAccount('expired-fail-auth');
    const result = await syncAccount(accountId, 'cron');

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('PROVIDER_AUTH');
    const [account] = await client`select status from social_account where id = ${accountId}`;
    expect(account?.status).toBe('needs_reauth');
    const notes = await client`select type from notification where user_id = ${userId}`;
    expect(notes).toMatchObject([{ type: 'account_needs_reauth' }]);
    expect(await runs(accountId)).toMatchObject([{ status: 'error', error_code: 'PROVIDER_AUTH' }]);
  });

  it('logs one JSON line per run with runId, account, duration and result, without tokens', async () => {
    const accountId = await createAccount('logged');
    const output = captureStdout();
    try {
      await syncAccount(accountId, 'manual');
    } finally {
      output.restore();
    }
    const entries = output.lines().map((line) => JSON.parse(line) as Record<string, unknown>);
    const finished = entries.find((entry) => entry.accountId === accountId && entry.result);
    expect(finished).toMatchObject({ accountId, userId, result: 'success', trigger: 'manual' });
    expect(typeof finished?.runId).toBe('string');
    expect(typeof finished?.durationMs).toBe('number');
    expect(output.lines().join('\n')).not.toContain('mock-access-logged');
  });
});

describe('runScheduledSync', () => {
  it('syncs due accounts, isolates failures and skips recent or inactive ones', async () => {
    const ok = await createAccount('cron-ok');
    const failing = await createAccount('cron-fail');
    const recent = await createAccount('cron-recent', new Date());
    const stale = await createAccount('cron-stale', new Date(Date.now() - 7 * 3_600_000));
    const reauth = await createAccount('cron-reauth');
    await client`update social_account set status = 'needs_reauth' where id = ${reauth}`;

    const summary = await runScheduledSync();

    expect(summary.processed).toBeGreaterThanOrEqual(3);
    expect(summary.failed).toBeGreaterThanOrEqual(1);
    expect(await runs(ok)).toMatchObject([{ status: 'success', trigger: 'cron' }]);
    expect(await runs(stale)).toMatchObject([{ status: 'success' }]);
    expect(await runs(failing)).toMatchObject([{ status: 'error' }]);
    expect(await runs(recent)).toHaveLength(0);
    expect(await runs(reauth)).toHaveLength(0);
  });
});

describe('syncAccountNow action', () => {
  it('syncs once and answers RATE_LIMITED within 5 minutes', async () => {
    const accountId = await createAccount('manual');
    const first = await syncAccountNow({ accountId });
    expect(first.ok).toBe(true);
    if (first.ok) expect(typeof first.data.runId).toBe('string');

    const second = await syncAccountNow({ accountId });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.error.code).toBe('RATE_LIMITED');
    expect(await runs(accountId)).toHaveLength(1);
  });

  it('rejects invalid input and answers NOT_FOUND for unknown or foreign accounts', async () => {
    const invalid = await syncAccountNow({ accountId: 'nope' });
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION');

    await client`delete from "user" where id = 'sync-other-user'`;
    await client`insert into "user" (id, name, email) values ('sync-other-user', 'Other', 'sync-other@example.com')`;
    const ownerId = userId;
    userId = 'sync-other-user';
    const foreign = await createAccount('foreign');
    userId = ownerId;
    try {
      const result = await syncAccountNow({ accountId: foreign });
      expect(!result.ok && result.error.code).toBe('NOT_FOUND');
      expect(await runs(foreign)).toHaveLength(0);
    } finally {
      await client`delete from "user" where id = 'sync-other-user'`;
    }
  });
});

describe('cron route', () => {
  const url = 'http://localhost:3000/api/cron/sync-metrics';

  it.each([
    ['no Authorization header', undefined],
    ['a wrong secret', 'Bearer wrong-secret'],
    ['the secret without Bearer', String(env.CRON_SECRET)],
  ])('answers 401 with %s', async (_label, authorization) => {
    const headers = authorization ? { authorization } : undefined;
    for (const handler of [cronRoute.GET, cronRoute.POST]) {
      const response = await handler(new Request(url, { method: 'POST', headers }));
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ error: { code: 'UNAUTHORIZED' } });
    }
  });

  it('runs the scheduled sync with the right secret on GET and POST', async () => {
    const accountId = await createAccount('cron-route');
    const headers = { authorization: `Bearer ${env.CRON_SECRET}` };

    const post = await cronRoute.POST(new Request(url, { method: 'POST', headers }));
    expect(post.status).toBe(200);
    const body = (await post.json()) as Record<string, number>;
    expect(body).toEqual({
      processed: expect.any(Number),
      succeeded: expect.any(Number),
      skipped: expect.any(Number),
      failed: expect.any(Number),
    });
    expect(body.processed).toBeGreaterThanOrEqual(1);
    expect(await runs(accountId)).toMatchObject([{ status: 'success' }]);

    const get = await cronRoute.GET(new Request(url, { headers }));
    expect(get.status).toBe(200);
  });
});
