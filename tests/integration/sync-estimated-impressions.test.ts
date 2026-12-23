import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { DailyAccountMetrics, ExternalPostData } from '@/modules/providers/types';

import { client, createAccount, createUser, deleteUsers } from './helpers/robustness';

const { tiktokProvider } = await import('@/modules/providers/tiktok');
const { xProvider } = await import('@/modules/providers/x');
const { youtubeProvider } = await import('@/modules/providers/youtube');
const { getAccountDetail } = await import('@/modules/metrics/service');
const { syncAccount } = await import('@/modules/metrics/sync-service');
const { getEnv } = await import('@/shared/config/env');

// Without keys the sync refuses the network; no request leaves, the providers are mocked.
Object.assign(getEnv(), {
  TIKTOK_CLIENT_KEY: 'fixture',
  TIKTOK_CLIENT_SECRET: 'fixture',
  X_CLIENT_ID: 'fixture',
  X_CLIENT_SECRET: 'fixture',
  GOOGLE_CLIENT_ID: 'fixture',
  GOOGLE_CLIENT_SECRET: 'fixture',
});

const USER = 'sync-estimated';
const PROVIDERS = { tiktok: tiktokProvider, x: xProvider, youtube: youtubeProvider };
let accountId = '';

async function setPlatform(platform: keyof typeof PROVIDERS): Promise<void> {
  await client`update social_account set platform = ${platform} where id = ${accountId}`;
}

type Post = { id: string; publishedAt?: string } & ExternalPostData['metrics'];

/** Syncs as if it were `at`, with these posts, and dates in the database what the sync stored. */
async function syncAt(
  at: string,
  posts: Post[],
  { cut = false, daily }: { cut?: boolean; daily?: DailyAccountMetrics[] } = {},
): Promise<void> {
  const now = new Date(at);
  for (const provider of Object.values(PROVIDERS)) {
    // CI has no keys of the networks.
    vi.spyOn(provider, 'isConfigured').mockReturnValue(true);
    vi.spyOn(provider, 'fetchDailyMetrics').mockImplementation(
      async (_tokens, _id, _from, to) => daily ?? [{ date: to, followers: 90 }],
    );
    vi.spyOn(provider, 'fetchRecentPosts').mockResolvedValue(
      posts.map(({ id, publishedAt = '2026-12-01T12:00:00Z', ...metrics }) => ({
        externalId: id,
        publishedAt: new Date(publishedAt),
        permalink: `https://example.com/${id}`,
        mediaType: 'video',
        metrics,
      })),
    );
  }
  const result = await syncAccount(accountId, 'cron', now);
  expect(result).toMatchObject({ ok: true });
  expect(result.ok && result.data.skipped).toBeFalsy();
  const runId = result.ok ? result.data.runId : '';
  // Cut: the process died before it could close the run, once its data was stored.
  await client`
    update sync_run set started_at = ${now}, finished_at = ${now},
      status = ${cut ? 'error' : 'success'}
    where id = ${runId}`;
  await client`update post_metric_snapshot set created_at = ${now} where captured_at = ${now}`;
}

async function impressions(): Promise<Record<string, number | null>> {
  const rows = await client<{ date: string; impressions: number | null }[]>`
    select date::text, impressions::int from account_metric_daily
    where social_account_id = ${accountId} order by date`;
  return Object.fromEntries(rows.map((row) => [row.date, row.impressions]));
}

beforeEach(async () => {
  await createUser(USER);
  await client`update "user" set timezone = 'America/Santo_Domingo' where id = ${USER}`;
  accountId = await createAccount(USER, 'estimada');
  await setPlatform('tiktok');
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await deleteUsers(USER);
  await client.end();
});

it.each([
  ['tiktok', 'views'],
  ['x', 'impressions'],
] as const)('estimates %s from what the %s of its posts grow', async (platform, metric) => {
  await setPlatform(platform);
  await syncAt('2026-12-10T15:00:00Z', [
    { id: 'a', [metric]: 100 },
    { id: 'b', [metric]: 40 },
  ]);
  expect(await impressions()).toEqual({ '2026-12-10': null });

  await syncAt('2026-12-11T15:00:00Z', [
    { id: 'a', [metric]: 130 },
    { id: 'b', [metric]: 45 },
  ]);
  expect(await impressions()).toEqual({ '2026-12-10': null, '2026-12-11': 35 });
});

it('replaces the estimate when the same day is synced again', async () => {
  await syncAt('2026-12-10T15:00:00Z', [{ id: 'a', views: 100 }]);
  await syncAt('2026-12-10T20:00:00Z', [{ id: 'a', views: 110 }]);
  expect(await impressions()).toEqual({ '2026-12-10': null });

  await syncAt('2026-12-11T12:00:00Z', [{ id: 'a', views: 130 }]);
  await syncAt('2026-12-11T18:00:00Z', [{ id: 'a', views: 150 }]);
  await syncAt('2026-12-11T23:00:00Z', [{ id: 'a', views: 150 }]);
  expect(await impressions()).toEqual({ '2026-12-10': null, '2026-12-11': 40 });
});

it('counts a whole post only if it was published after the previous sync', async () => {
  await syncAt('2026-12-10T15:00:00Z', [{ id: 'a', views: 100 }]);
  await syncAt('2026-12-11T15:00:00Z', [
    { id: 'a', views: 101 },
    { id: 'new', views: 20, publishedAt: '2026-12-10T18:00:00Z' },
    { id: 'old', views: 5000, publishedAt: '2026-11-20T18:00:00Z' },
  ]);
  expect(await impressions()).toMatchObject({ '2026-12-11': 21 });

  await syncAt('2026-12-12T15:00:00Z', [
    { id: 'a', views: 101 },
    { id: 'new', views: 25 },
    { id: 'old', views: 5003 },
  ]);
  expect(await impressions()).toMatchObject({ '2026-12-12': 8 });
});

it('counts a whole post published before a sync that failed without seeing it', async () => {
  await syncAt('2026-12-10T15:00:00Z', [{ id: 'a', views: 100 }]);
  await syncAt('2026-12-11T15:00:00Z', [{ id: 'a', views: 100 }], { cut: true });
  await syncAt('2026-12-12T15:00:00Z', [
    { id: 'a', views: 100 },
    { id: 'new', views: 20, publishedAt: '2026-12-10T18:00:00Z' },
  ]);
  expect(await impressions()).toMatchObject({ '2026-12-12': 20 });
});

it('counts the first post of an account that had none', async () => {
  await syncAt('2026-12-10T15:00:00Z', []);
  await syncAt('2026-12-11T15:00:00Z', [
    { id: 'new', views: 20, publishedAt: '2026-12-11T13:00:00Z' },
  ]);
  expect(await impressions()).toEqual({ '2026-12-10': null, '2026-12-11': 20 });
});

it('counts only what goes over the highest total seen, also after a missing one', async () => {
  await syncAt('2026-12-10T15:00:00Z', [
    { id: 'a', views: 100 },
    { id: 'b', views: 50 },
  ]);
  await syncAt('2026-12-11T15:00:00Z', [{ id: 'a', views: 80 }]);
  expect(await impressions()).toMatchObject({ '2026-12-11': 0 });

  await syncAt('2026-12-12T15:00:00Z', [
    { id: 'a', views: 80 },
    { id: 'b', likes: 3 },
  ]);
  await syncAt('2026-12-13T15:00:00Z', [
    { id: 'a', views: 85 },
    { id: 'b', views: 57 },
  ]);
  expect(await impressions()).toMatchObject({ '2026-12-12': 0, '2026-12-13': 7 });
});

it.each([
  ['a false zero', [5000, 0, 5010], [0, 10]],
  ['a drop that recovers', [100, 80, 100], [0, 0]],
])('does not count %s as new views', async (_label, totals, expected) => {
  for (const [index, views] of totals.entries()) {
    await syncAt(`2026-12-${10 + index}T15:00:00Z`, [{ id: 'a', views }]);
  }
  expect(await impressions()).toEqual({
    '2026-12-10': null,
    '2026-12-11': expected[0],
    '2026-12-12': expected[1],
  });
});

it('does not count twice a total that goes down within a day', async () => {
  await syncAt('2026-12-10T15:00:00Z', [{ id: 'a', views: 100 }]);
  await syncAt('2026-12-11T12:00:00Z', [{ id: 'a', views: 150 }]);
  await syncAt('2026-12-11T18:00:00Z', [{ id: 'a', views: 120 }]);
  await syncAt('2026-12-12T15:00:00Z', [{ id: 'a', views: 155 }]);
  expect(await impressions()).toEqual({ '2026-12-10': null, '2026-12-11': 50, '2026-12-12': 5 });
});

it.each([
  ['America/Santo_Domingo', 'Asia/Tokyo', '2026-12-11T03:00:00Z', '2026-12-11T10:00:00Z'],
  ['Asia/Tokyo', 'America/Santo_Domingo', '2026-12-11T02:00:00Z', '2026-12-11T15:00:00Z'],
])('adds up the same after moving from %s to %s', async (from, to, third, fourth) => {
  const setTimeZone = (timeZone: string) =>
    client`update "user" set timezone = ${timeZone} where id = ${USER}`;
  await setTimeZone(from);
  await syncAt('2026-12-09T15:00:00Z', [{ id: 'a', views: 100 }]);
  await syncAt('2026-12-10T15:00:00Z', [{ id: 'a', views: 110 }]);
  await syncAt(third, [{ id: 'a', views: 130 }]);
  await setTimeZone(to);
  await syncAt(fourth, [{ id: 'a', views: 140 }]);
  const days = Object.values(await impressions());
  expect(days.reduce<number>((sum, value) => sum + (value ?? 0), 0)).toBe(40);
});

it('splits the days at midnight in Santo Domingo', async () => {
  await syncAt('2026-12-10T15:00:00Z', [{ id: 'a', views: 100 }]);
  // 23:30 of the 11th and 00:30 of the 12th for the user; both are the 12th in UTC.
  await syncAt('2026-12-12T03:30:00Z', [{ id: 'a', views: 110 }]);
  await syncAt('2026-12-12T04:30:00Z', [{ id: 'a', views: 117 }]);
  expect(await impressions()).toEqual({ '2026-12-10': null, '2026-12-11': 10, '2026-12-12': 7 });
});

it('counts nothing twice east of UTC, where days are dated by UTC until it changes too', async () => {
  await client`update "user" set timezone = 'Asia/Tokyo' where id = ${USER}`;
  await syncAt('2026-12-10T05:00:00Z', [{ id: 'a', views: 100 }]);
  await syncAt('2026-12-11T05:00:00Z', [{ id: 'a', views: 110 }]);
  // 01:00 of the 12th in Tokyo, still the 11th in UTC.
  await syncAt('2026-12-11T16:00:00Z', [{ id: 'a', views: 115 }]);
  await syncAt('2026-12-12T05:00:00Z', [{ id: 'a', views: 122 }]);
  expect(await impressions()).toEqual({ '2026-12-10': null, '2026-12-11': 15, '2026-12-12': 7 });
});

it('does not count twice what a cut sync had stored, the same day or the next one', async () => {
  await syncAt('2026-12-10T15:00:00Z', [{ id: 'a', views: 100 }]);
  await syncAt('2026-12-11T12:00:00Z', [{ id: 'a', views: 110 }]);
  await syncAt('2026-12-11T18:00:00Z', [{ id: 'a', views: 130 }], { cut: true });
  await syncAt('2026-12-11T19:00:00Z', [{ id: 'a', views: 131 }]);
  expect(await impressions()).toMatchObject({ '2026-12-11': 31 });

  await syncAt('2026-12-12T15:00:00Z', [{ id: 'a', views: 150 }], { cut: true });
  await syncAt('2026-12-13T15:00:00Z', [{ id: 'a', views: 160 }]);
  await syncAt('2026-12-13T18:00:00Z', [{ id: 'a', views: 161 }]);
  // The retry replaced the snapshot of the cut sync, so its growth belongs to the 13th.
  expect(await impressions()).toEqual({
    '2026-12-10': null,
    '2026-12-11': 31,
    '2026-12-12': null,
    '2026-12-13': 30,
  });
});

it('leaves the official figure of the other networks alone', async () => {
  await setPlatform('youtube');
  const official = (date: string, value: number) => ({ daily: [{ date, impressions: value }] });
  await syncAt('2026-12-10T15:00:00Z', [{ id: 'a', views: 100 }], official('2026-12-10', 7));
  await syncAt('2026-12-11T15:00:00Z', [{ id: 'a', views: 900 }], official('2026-12-11', 9));
  await syncAt('2026-12-12T15:00:00Z', [{ id: 'a', views: 950 }]);
  expect(await impressions()).toEqual({
    '2026-12-10': 7,
    '2026-12-11': 9,
    '2026-12-12': null,
  });
});

it('leaves the other accounts alone', async () => {
  const other = await createAccount(USER, 'ajena');
  await client`
    insert into account_metric_daily (social_account_id, date, impressions)
    values (${other}, '2026-12-10', 7)`;
  await syncAt('2026-12-10T15:00:00Z', [{ id: 'a', views: 100 }]);
  const rows = await client<{ impressions: number | null }[]>`
    select impressions::int from account_metric_daily where social_account_id = ${other}`;
  expect(rows).toEqual([{ impressions: 7 }]);
});

it('gives the account no engagement rate, as before', async () => {
  const day = 86_400_000;
  const at = (daysBack: number) => new Date(Date.now() - daysBack * day).toISOString();
  await syncAt(at(2), [{ id: 'a', views: 100, likes: 5 }]);
  await syncAt(at(1), [{ id: 'a', views: 150, likes: 9 }]);
  const detail = await getAccountDetail(USER, accountId, {});
  expect(detail.ok && detail.data.account).toMatchObject({
    impressions: 50,
    engagements: null,
    engagementRate: null,
  });
});
