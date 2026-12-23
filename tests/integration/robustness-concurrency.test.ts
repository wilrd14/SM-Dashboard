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
// Real repository; `finishSyncRun` can be told to fail, as when the connection drops, and the
// calls to `startSyncRun` are counted.
vi.mock('@/modules/metrics/write-repository', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/metrics/write-repository')>();
  return {
    ...original,
    finishSyncRun: vi.fn(original.finishSyncRun),
    startSyncRun: vi.fn(original.startSyncRun),
  };
});

const cronRoute = await import('@/app/api/cron/sync-metrics/route');
const { syncAccountNow } = await import('@/modules/metrics/actions');
const { runScheduledSync, syncAccount } = await import('@/modules/metrics/sync-service');
const { finishSyncRun, releaseManualSync, startSyncRun } =
  await import('@/modules/metrics/write-repository');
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

/** Holds the network until `count` crons have reached their first account, so they overlap. */
function overlapSyncs(count: number): void {
  const original = mockProvider.fetchDailyMetrics.bind(mockProvider);
  // The cron takes accounts that were never synced in id order.
  const [firstId] = [...accountIds].sort();
  vi.spyOn(mockProvider, 'fetchDailyMetrics').mockImplementation(async (...args) => {
    await vi.waitFor(
      () => {
        const requests = vi.mocked(startSyncRun).mock.calls.filter(([id]) => id === firstId);
        expect(requests).toHaveLength(count);
      },
      { timeout: 5000 },
    );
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
    overlapSyncs(RUNS);
    const responses = await five(cron);
    const total = { processed: 0, succeeded: 0, skipped: 0, failed: 0 };
    for (const response of responses) {
      const summary = (await response.json()) as typeof total;
      total.processed += summary.processed;
      total.succeeded += summary.succeeded;
      total.skipped += summary.skipped;
      total.failed += summary.failed;
    }
    // Each account is synced by one cron and skipped by the other four.
    expect(total).toEqual({ processed: 15, succeeded: 3, skipped: 12, failed: 0 });
  });

  it('store one row per day and per post, and close every run', async () => {
    const rows = await stored();
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row).toMatchObject({ daily: 90, days: 90, posts: 5, keys: 5 });
      expect(row.snapshots).toBeGreaterThanOrEqual(5);
      expect((await syncRuns(row.id)).map((run) => run.status)).toEqual(['success']);
    }
  });

  it('store one snapshot per post', async () => {
    expect((await stored()).map((row) => row.snapshots)).toEqual([5, 5, 5]);
  });
});

describe('concurrent requests on one account', () => {
  it('store one snapshot per post when they overlap and another one when repeated', async () => {
    const accountId = accountIds[0] ?? '';
    const snapshots = async () => (await stored()).find((row) => row.id === accountId)?.snapshots;
    await five(() => syncAccount(accountId, 'cron'));
    expect(await snapshots()).toBe(5);
    await syncAccount(accountId, 'cron');
    expect(await snapshots()).toBe(10);
  });

  it('skips an account that was synced after the cron started', async () => {
    const accountId = accountIds[0] ?? '';
    const cronStart = new Date();
    await syncAccount(accountId, 'manual');
    expect(await syncAccount(accountId, 'cron', cronStart)).toMatchObject({
      data: { skipped: true },
    });
    expect(await syncRuns(accountId)).toHaveLength(1);
  });

  it('syncAccountNow answers RATE_LIMITED, without notifying, while a run is open', async () => {
    const accountId = accountIds[0] ?? '';
    await client`insert into sync_run (social_account_id, trigger) values (${accountId}, 'cron')`;
    expect(await syncAccountNow({ accountId })).toMatchObject({ error: { code: 'RATE_LIMITED' } });
    expect(await syncRuns(accountId)).toMatchObject([{ status: 'running' }]);
    expect(await client`select 1 from notification where user_id = ${USER}`).toHaveLength(0);
  });

  it('syncAccountNow can be used again as soon as the run that blocked it ends', async () => {
    const accountId = accountIds[0] ?? '';
    const { runId } = await startSyncRun(accountId, 'cron', new Date());
    const blocked = await five(() => syncAccountNow({ accountId }));
    expect(blocked.map((result) => !result.ok && result.error.code)).toEqual(
      Array(RUNS).fill('RATE_LIMITED'),
    );
    await finishSyncRun(runId, { status: 'error', errorCode: 'INTERNAL', errorMessage: 'x' });

    expect(await syncAccountNow({ accountId })).toMatchObject({ ok: true });
    expect(await syncAccountNow({ accountId })).toMatchObject({ error: { code: 'RATE_LIMITED' } });
    expect((await syncRuns(accountId)).map((run) => run.status)).toEqual(['error', 'success']);
  });

  it('a request that gives back its turn does not give back a later one', async () => {
    const accountId = accountIds[0] ?? '';
    const [earlier, later] = [new Date('2026-12-22T10:00:00Z'), new Date('2026-12-22T10:06:00Z')];
    const lastManualSync = async () => {
      const [row] = await client`select last_manual_sync_at as at from social_account
        where id = ${accountId}`;
      return row?.at as Date | null;
    };
    await client`update social_account set last_manual_sync_at = ${later} where id = ${accountId}`;
    await releaseManualSync(accountId, earlier);
    expect(await lastManualSync()).toEqual(later);
    await releaseManualSync(accountId, later);
    expect(await lastManualSync()).toBeNull();
  });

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

  it('keeps its error when the run ends after being closed', async () => {
    const accountId = accountIds[0] ?? '';
    const { runId } = await startSyncRun(accountId, 'cron', new Date());
    await client`update sync_run set started_at = now() - interval '11 minutes'
      where id = ${runId}`;
    await runScheduledSync();
    await finishSyncRun(runId, { status: 'success' });
    expect((await syncRuns(accountId))[0]).toMatchObject({
      status: 'error',
      error_message: 'Run not closed after 10 minutes',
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
