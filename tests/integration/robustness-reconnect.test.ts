import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { client, createAccount, createUser, deleteUsers, syncRuns } from './helpers/robustness';

// Real repository; `finishSyncRun` can be held to stop a run that has already stored its data.
vi.mock('@/modules/metrics/write-repository', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/metrics/write-repository')>();
  return { ...original, finishSyncRun: vi.fn(original.finishSyncRun) };
});

const { encryptSecret } = await import('@/shared/lib/crypto');
const { getTokensForAccount } = await import('@/modules/accounts/repository');
const { encryptTokens } = await import('@/modules/accounts/service');
const { syncAccount } = await import('@/modules/metrics/sync-service');
const { finishSyncRun } = await import('@/modules/metrics/write-repository');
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
