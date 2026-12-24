import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as PostsRepository from '@/modules/metrics/posts-repository';
import type * as Repository from '@/modules/metrics/repository';
import { getAccountDetail, getMetricsExport, getPublishedPosts } from '@/modules/metrics/service';

type MetricValues = Repository.MetricValues;

const repo = vi.hoisted(() => ({
  getLastDaysRange: vi.fn<typeof Repository.getLastDaysRange>(),
  getAccountsSummary: vi.fn<typeof Repository.getAccountsSummary>(),
  getAccountSeries: vi.fn<typeof Repository.getAccountSeries>(),
}));
const postsRepo = vi.hoisted(() => ({
  getTopPosts: vi.fn<typeof PostsRepository.getTopPosts>(),
  listPublishedPosts: vi.fn<typeof PostsRepository.listPublishedPosts>(),
}));

// Factories keep the real repositories (and their database client) out of unit tests.
vi.mock('@/modules/metrics/repository', () => repo);
vi.mock('@/modules/metrics/posts-repository', () => postsRepo);

const USER_ID = 'user-1';
const ACCOUNT_ID = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const OTHER_ACCOUNT_ID = '0a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d';
const CURRENT = { from: '2026-12-14', to: '2026-12-20' };

const EMPTY: MetricValues = {
  followers: null,
  impressions: null,
  reach: null,
  engagements: null,
  profileViews: null,
};

function account(id: string, values: Partial<MetricValues>): Repository.AccountSummary {
  return {
    ...EMPTY,
    ...values,
    accountId: id,
    platform: 'instagram',
    handle: 'demo',
    displayName: 'Demo',
    avatarUrl: null,
    profileUrl: 'https://example.com/demo',
    status: 'active',
    lastSyncedAt: null,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  repo.getLastDaysRange.mockResolvedValue(CURRENT);
  repo.getAccountsSummary.mockResolvedValue([]);
  repo.getAccountSeries.mockResolvedValue([]);
  postsRepo.getTopPosts.mockResolvedValue([]);
});

describe('getAccountDetail', () => {
  it('returns NOT_FOUND for another user account', async () => {
    repo.getAccountsSummary.mockResolvedValue([account(OTHER_ACCOUNT_ID, {})]);

    const result = await getAccountDetail(USER_ID, ACCOUNT_ID, {});

    expect(result).toEqual({
      ok: false,
      error: { code: 'NOT_FOUND', message: 'Cuenta no encontrada' },
    });
    expect(repo.getAccountSeries).not.toHaveBeenCalled();
    expect(postsRepo.getTopPosts).not.toHaveBeenCalled();
  });

  it('returns NOT_FOUND for an id that is not a UUID without querying', async () => {
    const result = await getAccountDetail(USER_ID, 'not-a-uuid', {});

    expect(result.ok).toBe(false);
    expect(repo.getLastDaysRange).not.toHaveBeenCalled();
  });

  it('returns the series, the summary with rate and the top 5 posts', async () => {
    repo.getAccountsSummary.mockResolvedValue([
      account(ACCOUNT_ID, { followers: 1200, impressions: 500, engagements: 25 }),
    ]);
    repo.getAccountSeries.mockResolvedValue([
      { ...EMPTY, date: '2026-12-15', followers: 1190, impressions: 200 },
    ]);

    const result = await getAccountDetail(USER_ID, ACCOUNT_ID, { range: '7' });

    if (!result.ok) throw new Error('expected ok');
    expect(result.data.range).toBe(7);
    expect(result.data.account.engagementRate).toBeCloseTo(0.05);
    expect(result.data.series).toHaveLength(7);
    expect(result.data.series[0]).toEqual({ ...EMPTY, date: '2026-12-14' });
    expect(result.data.series[1]?.followers).toBe(1190);
    expect(repo.getAccountsSummary).toHaveBeenCalledWith(USER_ID, CURRENT.from, CURRENT.to);
    expect(postsRepo.getTopPosts).toHaveBeenCalledWith(
      USER_ID,
      ACCOUNT_ID,
      CURRENT.from,
      CURRENT.to,
      5,
    );
  });

  it('falls back to 30 days on an invalid range', async () => {
    repo.getAccountsSummary.mockResolvedValue([account(ACCOUNT_ID, {})]);

    const result = await getAccountDetail(USER_ID, ACCOUNT_ID, { range: '15' });

    expect(result.ok && result.data.range).toBe(30);
    expect(repo.getLastDaysRange).toHaveBeenCalledWith(USER_ID, 30);
  });
});

describe('getPublishedPosts', () => {
  const emptyPage = { items: [], total: 0, page: 1, pageSize: 25, pageCount: 0 };

  it('passes filters, sort and page to the repository', async () => {
    postsRepo.listPublishedPosts.mockResolvedValue({ ...emptyPage, page: 2 });

    const result = await getPublishedPosts(USER_ID, {
      platforms: ['tiktok', 'youtube'],
      accountId: ACCOUNT_ID,
      sort: 'rate',
      dir: 'asc',
      page: '2',
    });

    expect(postsRepo.listPublishedPosts).toHaveBeenCalledWith(
      USER_ID,
      { platforms: ['tiktok', 'youtube'], accountId: ACCOUNT_ID },
      { by: 'rate', direction: 'asc' },
      2,
    );
    expect(result).toEqual({
      ok: true,
      data: {
        ...emptyPage,
        page: 2,
        platforms: ['tiktok', 'youtube'],
        accountId: ACCOUNT_ID,
        sort: { by: 'rate', direction: 'asc' },
      },
    });
  });

  it('falls back to all posts, newest first, page 1 on invalid params', async () => {
    postsRepo.listPublishedPosts.mockResolvedValue(emptyPage);

    await getPublishedPosts(USER_ID, {
      platforms: 'myspace',
      accountId: 'abc',
      sort: 'likes',
      dir: 'up',
      page: '-3',
    });

    expect(postsRepo.listPublishedPosts).toHaveBeenCalledWith(
      USER_ID,
      { platforms: [], accountId: undefined },
      { by: 'date', direction: 'desc' },
      1,
    );
  });
});

describe('getMetricsExport', () => {
  it('returns every account and day, with empty days and the daily rate', async () => {
    const range = { from: '2026-12-19', to: '2026-12-20' };
    repo.getAccountsSummary.mockResolvedValue([
      account(ACCOUNT_ID, {}),
      account(OTHER_ACCOUNT_ID, {}),
    ]);
    repo.getAccountSeries.mockImplementation(async (_userId, accountId) =>
      accountId === ACCOUNT_ID ? [{ ...EMPTY, date: range.to, reach: 100, engagements: 5 }] : [],
    );

    const rows = await getMetricsExport(USER_ID, range, ['instagram']);

    expect(rows.map((item) => [item.date, item.reach, item.engagementRate])).toEqual([
      ['2026-12-19', null, null],
      ['2026-12-20', 100, 0.05],
      ['2026-12-19', null, null],
      ['2026-12-20', null, null],
    ]);
    expect(rows[0]).toMatchObject({ platform: 'instagram', displayName: 'Demo' });
    expect(repo.getAccountsSummary).toHaveBeenCalledWith(USER_ID, range.from, range.to, [
      'instagram',
    ]);
  });
});
