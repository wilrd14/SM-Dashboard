import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  actAs,
  client,
  createAccount,
  createUser,
  cronSecret,
  deleteUsers,
  syncRuns,
} from './helpers/robustness';

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/navigation', () => ({ notFound: () => undefined }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
// Real repository; only `finishSyncRun` can be told to fail, as when the connection drops.
vi.mock('@/modules/metrics/write-repository', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/metrics/write-repository')>();
  return { ...original, finishSyncRun: vi.fn(original.finishSyncRun) };
});

const cronRoute = await import('@/app/api/cron/sync-metrics/route');
const { syncAccountNow } = await import('@/modules/metrics/actions');
const { runScheduledSync, syncAccount } = await import('@/modules/metrics/sync-service');
const { finishSyncRun } = await import('@/modules/metrics/write-repository');
const { mockProvider } = await import('@/modules/providers/mock');

const USER = 'robust-sync';
const RUNS = 5;
let accountIds: string[] = [];

function five<T>(action: () => Promise<T>): Promise<T[]> {
  return Promise.all(Array.from({ length: RUNS }, action));
}

async function cron(): Promise<Response> {
  const headers = { authorization: `Bearer ${cronSecret}` };
  return cronRoute.POST(
    new Request('http://localhost:3000/api/cron/sync-metrics', { method: 'POST', headers }),
  );
}

async function stored() {
  return client<
    { id: string; daily: number; days: number; posts: number; keys: number; snapshots: number }[]
  >`
    select a.id,
      (select count(*)::int from account_metric_daily m where m.social_account_id = a.id) as daily,
      (select count(distinct date)::int from account_metric_daily m
        where m.social_account_id = a.id) as days,
      (select count(*)::int from external_post p where p.social_account_id = a.id) as posts,
      (select count(distinct external_id)::int from external_post p
        where p.social_account_id = a.id) as keys,
      (select count(*)::int from post_metric_snapshot s join external_post p
        on p.id = s.external_post_id where p.social_account_id = a.id) as snapshots
    from social_account a where a.user_id = ${USER}`;
}

/** Holds the first `count` network calls until all have arrived, so the runs really overlap. */
function overlapNetworkCalls(count: number): void {
  const original = mockProvider.fetchDailyMetrics.bind(mockProvider);
  let waiting = 0;
  let release: () => void = () => undefined;
  const allArrived = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.spyOn(mockProvider, 'fetchDailyMetrics').mockImplementation(async (...args) => {
    waiting += 1;
    if (waiting === count) release();
    await allArrived;
    return original(...args);
  });
}

beforeEach(async () => {
  actAs(await createUser(USER));
  accountIds = [];
  for (const handle of ['overlap-a', 'overlap-b', 'overlap-c']) {
    accountIds.push(await createAccount(USER, handle));
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await deleteUsers(USER);
  await client.end();
});

describe('five concurrent syncs of the same accounts', () => {
  beforeEach(async () => {
    overlapNetworkCalls(RUNS);
    const responses = await five(cron);
    for (const response of responses) {
      expect(await response.json()).toEqual({ processed: 3, succeeded: 3, failed: 0 });
    }
  });

  it('store one row per day and per post, and close every run', async () => {
    const rows = await stored();
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row).toMatchObject({ daily: 90, days: 90, posts: 5, keys: 5 });
      expect(row.snapshots).toBeGreaterThanOrEqual(5);
      expect((await syncRuns(row.id)).map((run) => run.status)).toEqual(
        Array(RUNS).fill('success'),
      );
    }
  });

  // DEFECT (medium, RNF-05): nothing claims an account for the cron and post_metric_snapshot has
  // no unique key, so each overlapping run adds its own snapshot (25 instead of 5 per account).
  it.fails('store one snapshot per post', async () => {
    expect((await stored()).map((row) => row.snapshots)).toEqual([5, 5, 5]);
  });
});

describe('concurrent requests on one account', () => {
  it('syncAccountNow runs once and answers RATE_LIMITED to the other four', async () => {
    const accountId = accountIds[0] ?? '';
    const results = await five(() => syncAccountNow({ accountId }));
    const codes = results.map((result) => (result.ok ? 'OK' : result.error.code)).sort();
    expect(codes).toEqual(['OK', ...Array(RUNS - 1).fill('RATE_LIMITED')]);
    expect(await syncRuns(accountId)).toMatchObject([{ status: 'success' }]);
  });

  it('five auth failures move the account to needs_reauth with a single notification', async () => {
    const accountId = await createAccount(USER, 'fail-auth');
    await five(() => syncAccount(accountId, 'cron'));
    const [account] = await client`select status from social_account where id = ${accountId}`;
    expect(account?.status).toBe('needs_reauth');
    const notes = await client`select type from notification where user_id = ${USER}`;
    expect(notes).toEqual([{ type: 'account_needs_reauth' }]);
  });
});

describe('a sync_run that cannot be closed', () => {
  const lost = new Error('connection lost');

  describe('left open for more than 10 minutes', () => {
    let accountId = '';

    beforeEach(async () => {
      accountId = accountIds[0] ?? '';
      // Fails when closing as success and again when closing as error.
      vi.mocked(finishSyncRun).mockRejectedValueOnce(lost).mockRejectedValueOnce(lost);
      await expect(syncAccount(accountId, 'cron')).rejects.toThrow('connection lost');
      await client`update sync_run set started_at = now() - interval '11 minutes'
        where social_account_id = ${accountId}`;
      await runScheduledSync();
    });

    it('does not stop the next cron from syncing the other accounts', async () => {
      for (const id of accountIds.slice(1)) {
        expect(await syncRuns(id)).toMatchObject([{ status: 'success' }]);
      }
      expect(await syncRuns(accountId)).toHaveLength(1);
    });

    it('is closed as error by the next cron', async () => {
      expect(await syncRuns(accountId)).toMatchObject([{ status: 'error' }]);
    });
  });

  it('is left alone while it has been open for less than 10 minutes', async () => {
    const accountId = accountIds[0] ?? '';
    await client`insert into sync_run (social_account_id, trigger, started_at)
      values (${accountId}, 'cron', now() - interval '9 minutes')`;
    await client`update social_account set last_synced_at = now() where id = ${accountId}`;
    await runScheduledSync();
    expect(await syncRuns(accountId)).toMatchObject([{ status: 'running' }]);
  });

  describe('after an auth error', () => {
    let accountId = '';

    beforeEach(async () => {
      accountId = await createAccount(USER, 'fail-auth-unclosed');
      vi.mocked(finishSyncRun).mockRejectedValueOnce(lost);
      await expect(syncAccount(accountId, 'cron')).rejects.toThrow('connection lost');
    });

    it('leaves the run in running', async () => {
      expect(await syncRuns(accountId)).toMatchObject([{ status: 'running' }]);
    });

    it('still moves the account to needs_reauth', async () => {
      const [account] = await client`select status from social_account where id = ${accountId}`;
      expect(account?.status).toBe('needs_reauth');
    });
  });
});
