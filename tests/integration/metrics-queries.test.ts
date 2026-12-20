import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  accountMetricDaily,
  externalPost,
  postMetricSnapshot,
  socialAccount,
  user,
} from '@/db/schema';
import { loadEnv } from '@/shared/config/env';

for (const file of ['.env', '.env.local']) {
  try {
    process.loadEnvFile(file);
  } catch {
    // Optional local env files.
  }
}

const env = loadEnv();
const databaseUrl = env.DATABASE_URL_TEST ?? env.DATABASE_URL;
// The repository uses the shared client, which reads DATABASE_URL on first import.
process.env.DATABASE_URL = databaseUrl;

const client = postgres(databaseUrl, { max: 1 });
const db = drizzle(client);

const {
  getAccountSeries,
  getAccountsSummary,
  getDailyTotals,
  getLastDaysRange,
  getLatestFollowers,
} = await import('@/modules/metrics/repository');
const { getTopPosts, listPublishedPosts } = await import('@/modules/metrics/posts-repository');

const OWNER = 'metrics-q-owner';
const OTHER = 'metrics-q-other';
const ids = { insta: '', x: '', empty: '', foreign: '' };

type AccountInput = { userId: string; platform: 'instagram' | 'x' | 'youtube'; key: string };

async function createAccount({ userId, platform, key }: AccountInput): Promise<string> {
  const [row] = await db
    .insert(socialAccount)
    .values({
      userId,
      platform,
      externalId: `ext-${key}`,
      handle: `handle_${key}`,
      displayName: `Cuenta ${key}`,
      profileUrl: `https://example.com/${key}`,
      accessTokenEnc: 'v1:fake:fake:fake',
    })
    .returning({ id: socialAccount.id });
  if (!row) throw new Error('Account not inserted');
  return row.id;
}

type Snapshot = { at: string; impressions: number | null; reach: number | null; eng: number };

async function createPost(accountId: string, key: string, at: string, snaps: Snapshot[]) {
  const [post] = await db
    .insert(externalPost)
    .values({
      socialAccountId: accountId,
      externalId: key,
      publishedAt: new Date(at.includes('T') ? at : `${at}T12:00:00.000Z`),
      caption: `Post ${key}`,
      permalink: `https://example.com/p/${key}`,
      mediaType: 'image',
    })
    .returning({ id: externalPost.id });
  if (!post) throw new Error('Post not inserted');
  for (const snap of snaps) {
    await db.insert(postMetricSnapshot).values({
      externalPostId: post.id,
      capturedAt: new Date(snap.at),
      impressions: snap.impressions,
      reach: snap.reach,
      engagements: snap.eng,
    });
  }
}

async function seedData() {
  await client`delete from "user" where id in (${OWNER}, ${OTHER})`;
  await db.insert(user).values([
    {
      id: OWNER,
      name: 'Owner',
      email: 'metrics-q-owner@example.com',
      timezone: 'America/Santo_Domingo',
    },
    { id: OTHER, name: 'Other', email: 'metrics-q-other@example.com' },
  ]);
  ids.insta = await createAccount({ userId: OWNER, platform: 'instagram', key: 'mq-insta' });
  ids.x = await createAccount({ userId: OWNER, platform: 'x', key: 'mq-x' });
  ids.empty = await createAccount({ userId: OWNER, platform: 'youtube', key: 'mq-empty' });
  ids.foreign = await createAccount({ userId: OTHER, platform: 'instagram', key: 'mq-foreign' });

  const metric = { impressions: 100, reach: 50, engagements: 5, profileViews: null };
  await db.insert(accountMetricDaily).values([
    { socialAccountId: ids.insta, date: '2026-03-01', followers: 1000, ...metric },
    { socialAccountId: ids.insta, date: '2026-03-02', followers: 1010, ...metric },
    // X reports no reach and, on the last day, no followers.
    { socialAccountId: ids.x, date: '2026-03-01', followers: 300, impressions: 40, reach: null },
    { socialAccountId: ids.x, date: '2026-03-02', followers: null, impressions: 60, reach: null },
    { socialAccountId: ids.foreign, date: '2026-03-01', followers: 9999, ...metric },
    { socialAccountId: ids.foreign, date: '2026-03-02', followers: 9999, ...metric },
  ]);

  await createPost(ids.insta, 'mq-low', '2026-03-01', [
    { at: '2026-03-01T13:00:00Z', impressions: 100, reach: 100, eng: 50 },
    // Latest snapshot wins over the older, better one.
    { at: '2026-03-03T13:00:00Z', impressions: 200, reach: 100, eng: 10 },
  ]);
  await createPost(ids.insta, 'mq-high', '2026-03-02', [
    { at: '2026-03-03T13:00:00Z', impressions: 100, reach: 40, eng: 20 },
  ]);
  // No reach: rate uses impressions (30 / 100).
  await createPost(ids.x, 'mq-noreach', '2026-03-02', [
    { at: '2026-03-03T13:00:00Z', impressions: 100, reach: null, eng: 30 },
  ]);
  // 02:00 UTC on Mar 3 is still Mar 2 in Santo Domingo (UTC-4).
  await createPost(ids.x, 'mq-late', '2026-03-03T02:00:00.000Z', [
    { at: '2026-03-03T13:00:00Z', impressions: 100, reach: 100, eng: 5 },
  ]);
  await createPost(ids.insta, 'mq-out-of-range', '2026-02-01', [
    { at: '2026-02-02T13:00:00Z', impressions: 10, reach: 10, eng: 10 },
  ]);
  await createPost(ids.foreign, 'mq-foreign', '2026-03-02', [
    { at: '2026-03-03T13:00:00Z', impressions: 10, reach: 10, eng: 9 },
  ]);
  for (let index = 1; index <= 27; index += 1) {
    const day = `2026-01-${String(index).padStart(2, '0')}`;
    await createPost(ids.x, `mq-bulk-${index}`, day, []);
  }
}

describe('metrics queries', () => {
  beforeAll(seedData);

  afterAll(async () => {
    await client`delete from "user" where id in (${OWNER}, ${OTHER})`;
    await client.end();
  });

  it('sums daily totals per day and platform for the owner only, keeping null', async () => {
    const all = await getDailyTotals(OWNER, '2026-03-01', '2026-03-02');
    const shape = (row: (typeof all)[number]) => [
      row.date,
      row.platform,
      row.followers,
      row.impressions,
      row.reach,
      row.engagements,
      row.profileViews,
    ];
    expect(all.map(shape)).toEqual([
      ['2026-03-01', 'instagram', 1000, 100, 50, 5, null],
      ['2026-03-01', 'x', 300, 40, null, null, null],
      ['2026-03-02', 'instagram', 1010, 100, 50, 5, null],
      ['2026-03-02', 'x', null, 60, null, null, null],
    ]);

    const xOnly = await getDailyTotals(OWNER, '2026-03-02', '2026-03-02', ['x']);
    expect(xOnly.map(shape)).toEqual([['2026-03-02', 'x', null, 60, null, null, null]]);
    expect(await getDailyTotals(OTHER, '2026-03-01', '2026-03-01', ['x'])).toEqual([]);
  });

  it("computes the last N days from today in the user's time zone", async () => {
    const now = new Date('2026-03-03T02:00:00.000Z');
    // Santo Domingo is still on Mar 2; the other user keeps the UTC default.
    expect(await getLastDaysRange(OWNER, 7, now)).toEqual({ from: '2026-02-24', to: '2026-03-02' });
    expect(await getLastDaysRange(OTHER, 7, now)).toEqual({ from: '2026-02-25', to: '2026-03-03' });
    await expect(getLastDaysRange('metrics-q-missing', 7, now)).rejects.toThrow();
  });

  it('adds the latest reported followers per account', async () => {
    expect(await getLatestFollowers(OWNER, '2026-03-02')).toBe(1010 + 300);
    expect(await getLatestFollowers(OWNER, '2026-03-01', ['instagram'])).toBe(1000);
    expect(await getLatestFollowers(OWNER, '2026-03-02', ['youtube'])).toBeNull();
    expect(await getLatestFollowers(OTHER, '2026-03-02')).toBe(9999);
  });

  it('returns one account series only to its owner', async () => {
    const series = await getAccountSeries(OWNER, ids.x, '2026-03-01', '2026-03-02');
    expect(series.map((row) => [row.date, row.followers, row.reach])).toEqual([
      ['2026-03-01', 300, null],
      ['2026-03-02', null, null],
    ]);
    expect(await getAccountSeries(OWNER, ids.foreign, '2026-03-01', '2026-03-02')).toEqual([]);
  });

  it('summarises every owned account, including those without data', async () => {
    const summary = await getAccountsSummary(OWNER, '2026-03-01', '2026-03-02');
    expect(
      summary.map((row) => [row.accountId, row.followers, row.impressions, row.reach]),
    ).toEqual([
      [ids.insta, 1010, 200, 100],
      [ids.x, 300, 100, null],
      [ids.empty, null, null, null],
    ]);
    expect(summary[0]).not.toHaveProperty('accessTokenEnc');
    const filtered = await getAccountsSummary(OWNER, '2026-03-01', '2026-03-02', ['x']);
    expect(filtered.map((row) => row.accountId)).toEqual([ids.x]);
  });

  it('ranks top posts by the latest snapshot rate inside the range', async () => {
    const top = await getTopPosts(OWNER, ids.insta, '2026-03-01', '2026-03-02', 5);
    expect(top.map((row) => [row.permalink.split('/').pop(), row.engagementRate])).toEqual([
      ['mq-high', 0.5],
      ['mq-low', 0.1],
    ]);
    expect(await getTopPosts(OWNER, ids.insta, '2026-03-01', '2026-03-02', 1)).toHaveLength(1);
    expect(await getTopPosts(OWNER, ids.foreign, '2026-03-01', '2026-03-02', 5)).toEqual([]);
    const xDay = await getTopPosts(OWNER, ids.x, '2026-03-02', '2026-03-02', 5);
    expect(xDay.map((row) => row.caption)).toEqual(['Post mq-noreach', 'Post mq-late']);
    expect(xDay[0]?.engagementRate).toBeCloseTo(0.3);
    // With UTC the late post falls on Mar 3 and leaves the range.
    await client`update "user" set timezone = 'UTC' where id = ${OWNER}`;
    const utcDay = await getTopPosts(OWNER, ids.x, '2026-03-02', '2026-03-02', 5);
    await client`update "user" set timezone = 'America/Santo_Domingo' where id = ${OWNER}`;
    expect(utcDay.map((row) => row.caption)).toEqual(['Post mq-noreach']);
  });

  it('paginates, sorts and filters published posts of the owner', async () => {
    const byDate = { by: 'date', direction: 'desc' } as const;
    const first = await listPublishedPosts(OWNER, {}, byDate, 1);
    expect(first).toMatchObject({ total: 32, page: 1, pageSize: 25, pageCount: 2 });
    expect(first.items).toHaveLength(25);
    expect(first.items.every((row) => row.accountId !== ids.foreign)).toBe(true);
    const dates = first.items.map((row) => row.publishedAt.getTime());
    expect(dates).toEqual([...dates].sort((a, b) => b - a));

    const second = await listPublishedPosts(OWNER, {}, byDate, 2);
    expect(second.items).toHaveLength(7);
    expect(second.items.at(-1)?.caption).toBe('Post mq-bulk-1');

    const asc = await listPublishedPosts(OWNER, {}, { by: 'date', direction: 'asc' }, 1);
    expect(asc.items[0]?.caption).toBe('Post mq-bulk-1');

    const byRate = await listPublishedPosts(OWNER, {}, { by: 'rate', direction: 'desc' }, 1);
    expect(byRate.items.slice(0, 3).map((row) => row.caption)).toEqual([
      'Post mq-out-of-range',
      'Post mq-high',
      'Post mq-noreach',
    ]);
    expect(byRate.items.at(-1)?.engagementRate).toBeNull();

    const insta = await listPublishedPosts(OWNER, { platforms: ['instagram'] }, byDate, 1);
    expect(insta.total).toBe(3);
    const xAccount = await listPublishedPosts(OWNER, { accountId: ids.x }, byDate, 1);
    expect(xAccount.total).toBe(29);
    const foreign = await listPublishedPosts(OWNER, { accountId: ids.foreign }, byDate, 1);
    expect(foreign).toMatchObject({ total: 0, items: [], pageCount: 0 });
  });
});
