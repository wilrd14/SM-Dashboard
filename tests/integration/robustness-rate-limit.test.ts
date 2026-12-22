import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { client, createAccount, createUser, deleteUsers, syncRuns } from './helpers/robustness';

const { runScheduledSync, syncAccount } = await import('@/modules/metrics/sync-service');
const { providerFetch } = await import('@/modules/providers/http');
const { mockProvider } = await import('@/modules/providers/mock');

const USER = 'robust-429';
const HOUR = 3_600_000;
const sleeps: number[] = [];
let sleep: (ms: number) => Promise<void> = async () => undefined;
let fetchImpl = vi.fn<typeof fetch>();
let limitedId = '';
let healthyId = '';

function limited(retryAfter?: string): Response {
  const headers = retryAfter === undefined ? undefined : { 'retry-after': retryAfter };
  return new Response('Too many requests', { status: 429, headers });
}

beforeEach(async () => {
  await createUser(USER);
  // Never synced goes first in the cron, so the limited account is ahead of the healthy one.
  limitedId = await createAccount(USER, 'limited');
  healthyId = await createAccount(USER, 'healthy', {
    lastSyncedAt: new Date(Date.now() - 7 * HOUR),
  });
  sleeps.length = 0;
  sleep = async () => undefined;
  fetchImpl = vi.fn<typeof fetch>();
  // No real adapter exists yet: the mock one goes through the shared HTTP client, as they will.
  const original = mockProvider.fetchDailyMetrics.bind(mockProvider);
  vi.spyOn(mockProvider, 'fetchDailyMetrics').mockImplementation(async (...args) => {
    if (args[1] === 'mock-limited') {
      await providerFetch('https://network.example/metrics', undefined, {
        fetchImpl,
        sleep: (ms) => {
          sleeps.push(ms);
          return sleep(ms);
        },
      });
    }
    return original(...args);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await deleteUsers(USER);
  await client.end();
});

describe('a network answering 429 during a sync', () => {
  it('waits what Retry-After says and then finishes the sync', async () => {
    fetchImpl.mockResolvedValueOnce(limited('7')).mockResolvedValueOnce(new Response('{}'));
    expect(await syncAccount(limitedId, 'cron')).toMatchObject({ ok: true });
    expect(sleeps).toEqual([7000]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(await syncRuns(limitedId)).toMatchObject([{ status: 'success' }]);
  });

  it('backs off exponentially when there is no Retry-After', async () => {
    fetchImpl.mockImplementation(async () => limited());
    expect(await syncAccount(limitedId, 'cron')).toMatchObject({
      ok: false,
      error: { code: 'RATE_LIMITED' },
    });
    expect(sleeps).toEqual([250, 500]);
  });

  it('stops after 3 attempts, records RATE_LIMITED and lets the other account sync', async () => {
    fetchImpl.mockImplementation(async () => limited('2'));
    expect(await runScheduledSync()).toEqual({ processed: 2, succeeded: 1, skipped: 0, failed: 1 });

    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleeps).toEqual([2000, 2000]);
    expect(await syncRuns(limitedId)).toMatchObject([
      { status: 'error', error_code: 'RATE_LIMITED' },
    ]);
    expect(await syncRuns(healthyId)).toMatchObject([{ status: 'success' }]);
    // A rate limit is temporary: the account stays active and due, with nothing half stored.
    const [account] = await client`select a.status, a.last_synced_at,
      (select count(*)::int from account_metric_daily m where m.social_account_id = a.id) as daily
      from social_account a where a.id = ${limitedId}`;
    expect(account).toEqual({ status: 'active', last_synced_at: null, daily: 0 });
  });
});

describe('a 429 asking to wait one hour', () => {
  let release: () => void = () => undefined;
  let cron: Promise<unknown> = Promise.resolve();

  beforeEach(async () => {
    fetchImpl.mockResolvedValueOnce(limited('3600')).mockResolvedValueOnce(new Response('{}'));
    // Stands for the real one-hour timer; released at the end so nothing outlives the test.
    sleep = () => new Promise((resolve) => (release = resolve));
    cron = runScheduledSync();
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalled(), { timeout: 5000 });
  });

  afterEach(async () => {
    release();
    await cron;
  });

  it('ends as RATE_LIMITED without waiting or trying again', async () => {
    await vi.waitFor(
      async () =>
        expect(await syncRuns(limitedId)).toMatchObject([
          { status: 'error', error_code: 'RATE_LIMITED' },
        ]),
      { timeout: 2000 },
    );
    expect(sleeps).toEqual([]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('does not hold back the other accounts', async () => {
    await vi.waitFor(
      async () => expect(await syncRuns(healthyId)).toMatchObject([{ status: 'success' }]),
      { timeout: 2000 },
    );
  });
});
