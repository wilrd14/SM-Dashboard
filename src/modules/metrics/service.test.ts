import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as PostsRepository from '@/modules/metrics/posts-repository';
import type * as Repository from '@/modules/metrics/repository';
import {
  engagementRate,
  getDashboard,
  relativeChange,
} from '@/modules/metrics/service';

type MetricValues = Repository.MetricValues;

const repo = vi.hoisted(() => ({
  getLastDaysRange: vi.fn<typeof Repository.getLastDaysRange>(),
  getDailyTotals: vi.fn<typeof Repository.getDailyTotals>(),
  getLatestFollowers: vi.fn<typeof Repository.getLatestFollowers>(),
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
const PREVIOUS = { from: '2026-12-07', to: '2026-12-13' };

const EMPTY: MetricValues = {
  followers: null,
  impressions: null,
  reach: null,
  engagements: null,
  profileViews: null,
};

function row(
  date: string,
  platform: Repository.Platform,
  values: Partial<MetricValues>,
): Repository.DailyPlatformMetrics {
  return { ...EMPTY, ...values, date, platform };
}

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

// Current range rows when called with CURRENT.from, previous range rows otherwise.
function mockTotals(
  current: Repository.DailyPlatformMetrics[],
  previous: Repository.DailyPlatformMetrics[],
) {
  repo.getDailyTotals.mockImplementation(async (_userId, from) =>
    from === CURRENT.from ? current : previous,
  );
}

function mockFollowers(current: number | null, previous: number | null) {
  repo.getLatestFollowers.mockImplementation(async (_userId, date) =>
    date === CURRENT.to ? current : previous,
  );
}

async function dashboard(input: unknown = { range: '7' }) {
  const result = await getDashboard(USER_ID, input);
  if (!result.ok) throw new Error('expected ok');
  return result.data;
}

beforeEach(() => {
  vi.resetAllMocks();
  repo.getLastDaysRange.mockResolvedValue(CURRENT);
  repo.getAccountsSummary.mockResolvedValue([]);
  repo.getAccountSeries.mockResolvedValue([]);
  postsRepo.getTopPosts.mockResolvedValue([]);
  mockTotals([], []);
  mockFollowers(null, null);
});

describe('relativeChange', () => {
  it('returns positive and negative changes as fractions', () => {
    expect(relativeChange(110, 100)).toBeCloseTo(0.1);
    expect(relativeChange(80, 100)).toBeCloseTo(-0.2);
  });

  it('returns null when the previous value is 0 or missing, or the current is missing', () => {
    expect(relativeChange(50, 0)).toBeNull();
    expect(relativeChange(50, null)).toBeNull();
    expect(relativeChange(null, 50)).toBeNull();
  });
});

describe('engagementRate', () => {
  it('divides engagements by reach when there is reach', () => {
    expect(engagementRate([{ reach: 200, impressions: 1000, engagements: 10 }])).toBeCloseTo(0.05);
  });

  it('falls back to impressions when there is no reach', () => {
    expect(engagementRate([{ reach: null, impressions: 500, engagements: 10 }])).toBeCloseTo(0.02);
  });

  it('mixes rows with and without reach, each with its own base', () => {
    const rate = engagementRate([
      { reach: 50, impressions: 100, engagements: 10 },
      { reach: null, impressions: 200, engagements: 20 },
    ]);
    expect(rate).toBeCloseTo(30 / 250);
  });

  it('is null without engagements, without a base or with a base of 0', () => {
    expect(engagementRate([])).toBeNull();
    expect(engagementRate([{ reach: 100, impressions: 100, engagements: null }])).toBeNull();
    expect(engagementRate([{ reach: null, impressions: null, engagements: 5 }])).toBeNull();
    expect(engagementRate([{ reach: 0, impressions: 0, engagements: 0 }])).toBeNull();
  });
});

describe('getDashboard', () => {
  it('compares against the previous range of the same length', async () => {
    await dashboard({ range: '7' });

    expect(repo.getLastDaysRange).toHaveBeenCalledWith(USER_ID, 7);
    expect(repo.getDailyTotals).toHaveBeenCalledWith(USER_ID, CURRENT.from, CURRENT.to, []);
    expect(repo.getDailyTotals).toHaveBeenCalledWith(USER_ID, PREVIOUS.from, PREVIOUS.to, []);
    expect(repo.getLatestFollowers).toHaveBeenCalledWith(USER_ID, CURRENT.to, []);
    expect(repo.getLatestFollowers).toHaveBeenCalledWith(USER_ID, PREVIOUS.to, []);
  });

  it('reports positive variations', async () => {
    mockTotals(
      [row('2026-12-14', 'instagram', { impressions: 300, reach: 150, engagements: 30 })],
      [row('2026-12-07', 'instagram', { impressions: 100, reach: 50, engagements: 10 })],
    );
    mockFollowers(1100, 1000);

    const { kpis } = await dashboard();

    expect(kpis.followers).toEqual({ value: 1100, previous: 1000, change: 0.1 });
    expect(kpis.impressions).toEqual({ value: 300, previous: 100, change: 2 });
    expect(kpis.reach).toEqual({ value: 150, previous: 50, change: 2 });
    expect(kpis.engagements).toEqual({ value: 30, previous: 10, change: 2 });
    expect(kpis.engagementRate.value).toBeCloseTo(0.2);
    expect(kpis.engagementRate.change).toBeCloseTo(0);
  });

  it('reports negative variations', async () => {
    mockTotals(
      [row('2026-12-15', 'x', { impressions: 80, engagements: 4 })],
      [row('2026-12-08', 'x', { impressions: 100, engagements: 10 })],
    );
    mockFollowers(900, 1000);

    const { kpis } = await dashboard();

    expect(kpis.followers.change).toBeCloseTo(-0.1);
    expect(kpis.impressions.change).toBeCloseTo(-0.2);
    expect(kpis.engagements.change).toBeCloseTo(-0.6);
    expect(kpis.engagementRate.value).toBeCloseTo(0.05);
    expect(kpis.engagementRate.previous).toBeCloseTo(0.1);
    expect(kpis.engagementRate.change).toBeCloseTo(-0.5);
  });

  it('has no variation when the previous range is empty or 0', async () => {
    mockTotals(
      [row('2026-12-14', 'instagram', { impressions: 300, reach: 150, engagements: 30 })],
      [row('2026-12-07', 'instagram', { impressions: 0 })],
    );
    mockFollowers(1100, null);

    const { kpis } = await dashboard();

    expect(kpis.followers).toEqual({ value: 1100, previous: null, change: null });
    expect(kpis.impressions).toEqual({ value: 300, previous: 0, change: null });
    expect(kpis.reach).toEqual({ value: 150, previous: null, change: null });
    expect(kpis.engagementRate.previous).toBeNull();
    expect(kpis.engagementRate.change).toBeNull();
  });

  it('keeps a metric no network reports as null, never 0', async () => {
    mockTotals(
      [
        row('2026-12-14', 'x', { impressions: 200, engagements: 10 }),
        row('2026-12-15', 'x', { impressions: 300, engagements: 15 }),
      ],
      [],
    );

    const { kpis, series } = await dashboard();

    expect(kpis.reach).toEqual({ value: null, previous: null, change: null });
    expect(kpis.followers.value).toBeNull();
    expect(kpis.engagementRate.value).toBeCloseTo(25 / 500);
    expect(series[0]?.total.reach).toBeNull();
  });

  it('builds a daily series per network and day total for every day', async () => {
    mockTotals(
      [
        row('2026-12-14', 'instagram', { followers: 1000, impressions: 100, reach: 40 }),
        row('2026-12-14', 'x', { followers: 500, impressions: 50 }),
        row('2026-12-16', 'x', { followers: 510, impressions: 60 }),
      ],
      [],
    );

    const { series } = await dashboard();

    expect(series.map((day) => day.date)).toEqual([
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
    ]);
    expect(series[0]?.total).toEqual({ ...EMPTY, followers: 1500, impressions: 150, reach: 40 });
    expect(series[0]?.platforms.map((item) => item.platform)).toEqual(['instagram', 'x']);
    expect(series[1]).toEqual({ date: '2026-12-15', total: EMPTY, platforms: [] });
    expect(series[2]?.total.followers).toBe(510);
  });

  it('adds the engagement rate to each account summary', async () => {
    repo.getAccountsSummary.mockResolvedValue([
      account(ACCOUNT_ID, { reach: 200, impressions: 400, engagements: 20 }),
      account(OTHER_ACCOUNT_ID, {}),
    ]);

    const { accounts } = await dashboard();

    expect(accounts[0]?.engagementRate).toBeCloseTo(0.1);
    expect(accounts[1]?.engagementRate).toBeNull();
  });

  it('passes valid networks and range through', async () => {
    const data = await dashboard({ range: '90', platforms: 'x,instagram' });

    expect(data.range).toBe(90);
    expect(data.platforms).toEqual(['instagram', 'x']);
    expect(data.current).toEqual(CURRENT);
    expect(repo.getLastDaysRange).toHaveBeenCalledWith(USER_ID, 90);
    expect(repo.getAccountsSummary).toHaveBeenCalledWith(USER_ID, CURRENT.from, CURRENT.to, [
      'instagram',
      'x',
    ]);
  });

  it('falls back to 30 days and all networks on invalid params', async () => {
    repo.getLastDaysRange.mockResolvedValue({ from: '2026-11-21', to: '2026-12-20' });

    const data = await dashboard({ range: '15', platforms: 'myspace' });

    expect(data.range).toBe(30);
    expect(data.platforms).toEqual([]);
    expect(data.previous).toEqual({ from: '2026-10-22', to: '2026-11-20' });
    expect(data.series).toHaveLength(30);
    expect(repo.getLastDaysRange).toHaveBeenCalledWith(USER_ID, 30);
  });
});
