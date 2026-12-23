import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { client, createAccount, createUser, deleteUsers, syncRuns } from './helpers/robustness';

// Real repository; `finishSyncRun` can be held to stop a run that has already stored its data.
vi.mock('@/modules/metrics/write-repository', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/metrics/write-repository')>();
  return { ...original, finishSyncRun: vi.fn(original.finishSyncRun) };
});

const { db } = await import('@/db/client');
const { encryptSecret } = await import('@/shared/lib/crypto');
const { getTokensForAccount, setNeedsReauth } = await import('@/modules/accounts/repository');
const { encryptTokens } = await import('@/modules/accounts/service');
const { syncAccount } = await import('@/modules/metrics/sync-service');
const { closeStaleSyncRuns, finishSyncRun } = await import('@/modules/metrics/write-repository');
const { mockProvider } = await import('@/modules/providers/mock');
const { ProviderError } = await import('@/modules/providers/types');
const original = await vi.importActual<typeof import('@/modules/metrics/write-repository')>(
  '@/modules/metrics/write-repository',
);

const USER = 'robust-reconnect';
const NEW_TOKEN = 'new-token';
const revoked = new ProviderError('auth', 'HTTP 401');
let accountId = '';

function gate() {
  let open: () => void = () => undefined;
  let arrive: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => (open = resolve));
  const reached = new Promise<void>((resolve) => (arrive = resolve));
  const wait = async () => {
    arrive();
    await opened;
  };
  return { open, reached, wait };
}

/** What the OAuth callback stores, followed by the sync it starts. */
async function reconnect() {
  await client`update social_account set status = 'active', token_expires_at = null,
    access_token_enc = ${encryptSecret(NEW_TOKEN)} where id = ${accountId}`;
  return syncAccount(accountId, 'connect');
}

async function snapshotIds() {
  const rows = await client<{ id: string }[]>`select s.id from post_metric_snapshot s
    join external_post p on p.id = s.external_post_id
    where p.social_account_id = ${accountId}`;
  return rows.map((row) => row.id);
}

async function state() {
  const [row] = await client`select a.status,
    (select count(*)::int from post_metric_snapshot s join external_post p
      on p.id = s.external_post_id where p.social_account_id = a.id) as snapshots,
    (select count(*)::int from notification n where n.user_id = a.user_id) as notifications
    from social_account a where a.id = ${accountId}`;
  return row;
}

beforeEach(async () => {
  await createUser(USER);
  accountId = await createAccount(USER, 'reconnected', { refreshToken: 'old-refresh' });
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await deleteUsers(USER);
  await client.end();
});

const HEALTHY = { status: 'active', snapshots: 5, notifications: 0 };

describe('reconnecting an account while an older run is open', () => {
  it('syncs with the new token when the older run is dead', async () => {
    await client`insert into sync_run (social_account_id, trigger) values (${accountId}, 'cron')`;
    const fetchPosts = vi.spyOn(mockProvider, 'fetchRecentPosts');
    const result = await reconnect();
    expect(result).toEqual({ ok: true, data: { runId: expect.any(String) } });
    expect(fetchPosts.mock.calls[0]?.[0].accessToken).toBe(NEW_TOKEN);
    expect((await syncRuns(accountId)).map((run) => run.status)).toEqual(['error', 'success']);
    expect(await state()).toEqual(HEALTHY);
  });

  it.each([
    ['is rejected by the network', true],
    ['receives its data', false],
  ])('ignores the older run if it later %s', async (_label, fails) => {
    const hold = gate();
    const fetchPosts = mockProvider.fetchRecentPosts.bind(mockProvider);
    vi.spyOn(mockProvider, 'fetchRecentPosts').mockImplementationOnce(async (...args) => {
      await hold.wait();
      if (fails) throw revoked;
      return fetchPosts(...args);
    });
    const older = syncAccount(accountId, 'cron');
    await hold.reached;
    expect(await reconnect()).toMatchObject({ ok: true });
    hold.open();

    expect(await older).toMatchObject({ ok: true, data: { skipped: true } });
    expect(await state()).toEqual(HEALTHY);
    expect((await syncRuns(accountId)).map((run) => run.status)).toEqual(['error', 'success']);
  });

  it('also ignores a run of over 10 minutes when any other sync starts', async () => {
    const hold = gate();
    vi.mocked(finishSyncRun).mockImplementationOnce(async (...args) => {
      await hold.wait();
      return original.finishSyncRun(...args);
    });
    const older = syncAccount(accountId, 'cron');
    await hold.reached;
    await client`update sync_run set started_at = now() - interval '11 minutes'
      where social_account_id = ${accountId}`;
    expect(await syncAccount(accountId, 'manual')).toMatchObject({ ok: true });
    hold.open();
    await older;

    expect(await state()).toEqual(HEALTHY);
    expect((await syncRuns(accountId)).map((run) => run.status)).toEqual(['error', 'success']);
  });

  it('replaces the snapshots the older run had already stored', async () => {
    await syncAccount(accountId, 'cron');
    const hold = gate();
    vi.mocked(finishSyncRun).mockImplementationOnce(async (...args) => {
      await hold.wait();
      return original.finishSyncRun(...args);
    });
    const older = syncAccount(accountId, 'cron');
    await hold.reached;
    expect(await state()).toMatchObject({ snapshots: 10 });
    await reconnect();
    hold.open();
    await older;

    // Five of the first, finished sync and five of the overlapping pair.
    expect(await state()).toEqual({ ...HEALTHY, snapshots: 10 });
    expect((await syncRuns(accountId)).map((run) => run.status)).toEqual([
      'success',
      'error',
      'success',
    ]);
  });

  it('keeps its snapshots when its transaction began before the run it replaces', async () => {
    const [locking, fetching] = [gate(), gate()];
    // The transaction that opens the reconnection has begun, but has not locked the account yet.
    const transaction = db.transaction.bind(db);
    vi.spyOn(db, 'transaction').mockImplementationOnce((action, config) =>
      transaction(async (tx) => {
        await locking.wait();
        return action(tx);
      }, config),
    );
    const reconnection = reconnect();
    await locking.reached;
    const fetchDaily = mockProvider.fetchDailyMetrics.bind(mockProvider);
    vi.spyOn(mockProvider, 'fetchDailyMetrics').mockImplementationOnce(async (...args) => {
      await fetching.wait();
      return fetchDaily(...args);
    });
    const replaced = syncAccount(accountId, 'cron');
    await fetching.reached;
    locking.open();
    expect(await reconnection).toEqual({ ok: true, data: { runId: expect.any(String) } });
    fetching.open();
    expect(await replaced).toMatchObject({ ok: true, data: { skipped: true } });
    const stored = await snapshotIds();
    expect(stored).toHaveLength(5);

    await syncAccount(accountId, 'manual');
    expect(await snapshotIds()).toEqual(expect.arrayContaining(stored));
    expect((await syncRuns(accountId)).map((run) => run.status)).toEqual([
      'error',
      'success',
      'success',
    ]);
  });

  describe('after a finished sync and another one cut once it had stored its snapshots', () => {
    const failingSync = async () => {
      vi.spyOn(mockProvider, 'fetchDailyMetrics').mockRejectedValueOnce(new Error('offline'));
      expect((await syncAccount(accountId, 'manual')).ok).toBe(false);
    };

    it.each([
      ['the next sync closes it', async () => undefined],
      ['the cron closes it', closeStaleSyncRuns],
      ['the next sync closes it and fails', failingSync],
    ])('leaves one snapshot of the cut one when %s', async (_label, close) => {
      await syncAccount(accountId, 'cron');
      const finished = await snapshotIds();
      const lost = new Error('connection lost');
      vi.mocked(finishSyncRun).mockRejectedValueOnce(lost).mockRejectedValueOnce(lost);
      await expect(syncAccount(accountId, 'cron')).rejects.toThrow('connection lost');
      const cut = (await snapshotIds()).filter((id) => !finished.includes(id));
      expect(cut).toHaveLength(5);
      await client`update sync_run set started_at = started_at - interval '11 minutes'
        where social_account_id = ${accountId}`;
      await client`update post_metric_snapshot set created_at = created_at - interval '11 minutes'
        where id = any(${[...finished, ...cut]})`;

      await close();
      expect((await syncAccount(accountId, 'manual')).ok).toBe(true);
      const stored = await snapshotIds();
      expect(stored).toHaveLength(10);
      expect(stored).toEqual(expect.arrayContaining(finished));
      expect(stored.filter((id) => cut.includes(id))).toEqual([]);

      // The sync that took its place is a finished one too: the next one keeps it.
      await syncAccount(accountId, 'manual');
      expect(await snapshotIds()).toEqual(expect.arrayContaining(stored));
    });
  });

  it.each([
    ['is rejected', true],
    ['succeeds', false],
  ])('keeps the new tokens if an older renewal %s', async (_label, fails) => {
    await client`update social_account set token_expires_at = now() where id = ${accountId}`;
    const hold = gate();
    vi.spyOn(mockProvider, 'refreshTokens').mockImplementationOnce(async () => {
      await hold.wait();
      if (fails) throw revoked;
      return { accessToken: 'renewed-old-token', scopes: [] };
    });
    const older = syncAccount(accountId, 'cron');
    await hold.reached;
    await reconnect();
    const stored = (await getTokensForAccount(accountId))?.accessTokenEnc;
    hold.open();
    await older;

    expect(await state()).toEqual(HEALTHY);
    expect((await getTokensForAccount(accountId))?.accessTokenEnc).toBe(stored);
  });

  it('is not undone by a rejection of the tokens it replaced', async () => {
    const rejected = (await getTokensForAccount(accountId))?.accessTokenEnc ?? '';
    await reconnect();
    expect(await setNeedsReauth(accountId, rejected)).toBe(false);
    expect(await state()).toEqual(HEALTHY);

    const current = (await getTokensForAccount(accountId))?.accessTokenEnc ?? '';
    expect(await setNeedsReauth(accountId, current)).toBe(true);
    expect(await state()).toMatchObject({ status: 'needs_reauth' });
  });

  it('is not undone by a rejection that arrives before its sync opens', async () => {
    vi.spyOn(mockProvider, 'fetchDailyMetrics').mockImplementationOnce(async () => {
      const { accessTokenEnc } = encryptTokens({ accessToken: NEW_TOKEN, scopes: [] });
      await client`update social_account set access_token_enc = ${accessTokenEnc}
        where id = ${accountId}`;
      throw revoked;
    });
    await syncAccount(accountId, 'cron');
    expect(await state()).toMatchObject({ status: 'active', notifications: 0 });
  });
});
