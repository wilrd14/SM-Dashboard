import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { client, createAccount, createUser, deleteUsers } from './helpers/robustness';

const { getAccountDetail } = await import('@/modules/metrics/service');
const { syncAccount } = await import('@/modules/metrics/sync-service');
const { mockProvider } = await import('@/modules/providers/mock');

const USER = 'sync-window';
let accountId = '';

beforeEach(async () => {
  await createUser(USER);
  accountId = await createAccount(USER, 'window');
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await deleteUsers(USER);
  await client.end();
});

describe('days asked to the network', () => {
  it.each([
    ['23:30 in Santo Domingo', 'America/Santo_Domingo', '2026-12-23T03:30:00Z', '2026-12-22'],
    [
      '08:00 in Tokyo, still the day before in UTC',
      'Asia/Tokyo',
      '2026-12-22T23:00:00Z',
      '2026-12-22',
    ],
    ['10:00 in Tokyo', 'Asia/Tokyo', '2026-12-23T01:00:00Z', '2026-12-23'],
  ])('at %s end on a day the dashboard shows', async (_label, timezone, instant, to) => {
    await client`update "user" set timezone = ${timezone} where id = ${USER}`;
    const now = new Date(instant);
    vi.useFakeTimers({ toFake: ['Date'], now });
    // Like most networks, gives the follower total only on the day of the sync.
    const fetchDaily = vi
      .spyOn(mockProvider, 'fetchDailyMetrics')
      .mockImplementation(async (_tokens, _id, _from, date) => [{ date, followers: 311 }]);
    expect((await syncAccount(accountId, 'manual', now)).ok).toBe(true);

    expect(fetchDaily.mock.calls[0]?.[3]).toBe(to);
    const detail = await getAccountDetail(USER, accountId, { range: 7 });
    expect(detail.ok && detail.data.account.followers).toBe(311);
  });
});
