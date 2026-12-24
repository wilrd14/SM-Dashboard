import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { client, createAccount, createUser, deleteUsers } from './helpers/robustness';

const { getAccountDetail } = await import('@/modules/metrics/service');
const { syncAccount } = await import('@/modules/metrics/sync-service');
const { mockProvider } = await import('@/modules/providers/mock');

const USER = 'sync-storage';
let accountId = '';

beforeEach(async () => {
  await createUser(USER);
  accountId = await createAccount(USER, 'storage');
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

it('keeps the last metrics of a post when the network gives none, and updates the post', async () => {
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
    // Of a sync that was cut after storing them, only those that come again are replaced.
    await client`update sync_run set status = 'error' where social_account_id = ${accountId}`;
    fetchPosts.mockResolvedValueOnce([post('a', 'four', {}), post('b', 'four', { likes: 9 })]);
    expect((await syncAccount(accountId, 'manual')).ok).toBe(true);
    expect(await stored()).toEqual([
      { caption: 'four', likes: [3] },
      { caption: 'four', likes: [9] },
    ]);
  } finally {
    fetchPosts.mockRestore();
  }
});
