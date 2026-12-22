import { execFileSync } from 'node:child_process';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { client, databaseUrl, deleteUsers } from './helpers/robustness';

const { listAccounts } = await import('@/modules/accounts/service');
const queries = await import('@/modules/metrics/repository');
const { getAccountDetail, getDashboard, getPublishedPosts } =
  await import('@/modules/metrics/service');

/** The user `src/db/seed.ts` creates, here in the test database. */
const USER = 'demo-user';
const LIMIT_MS = 300;
const WARMUP = 5;
const SAMPLES = 20;
const report: Record<string, { medianMs: number; maxMs: number }> = {};
let range = { from: '', to: '' };
let accountId = '';

beforeAll(async () => {
  // The real seed, so the volume measured is the one RNF-06 names.
  execFileSync(process.execPath, ['--experimental-strip-types', 'src/db/seed.ts'], {
    env: { ...process.env, DATABASE_URL: databaseUrl },
  });
  await client`analyze`;
  range = await queries.getLastDaysRange(USER, 90);
  accountId = (await listAccounts(USER))[0]?.id ?? '';
}, 60_000);

afterAll(async () => {
  process.stdout.write(`Query times (${SAMPLES} samples): ${JSON.stringify(report, null, 2)}\n`);
  await deleteUsers(USER);
  await client.end();
});

describe('dashboard queries with the seed (RNF-06)', () => {
  it('measures the volume RNF-06 asks for', async () => {
    const [row] = await client`select count(distinct a.id)::int as accounts, count(*)::int as days
      from social_account a join account_metric_daily m on m.social_account_id = a.id
      where a.user_id = ${USER}`;
    expect(row).toEqual({ accounts: 10, days: 3650 });
    const dashboard = await getDashboard(USER, { range: '90' });
    expect(dashboard.ok && dashboard.data.accounts).toHaveLength(10);
    expect(dashboard.ok && dashboard.data.series).toHaveLength(90);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['getLastDaysRange', () => queries.getLastDaysRange(USER, 90)],
    ['getDailyTotals 90 d', () => queries.getDailyTotals(USER, range.from, range.to)],
    ['getLatestFollowers', () => queries.getLatestFollowers(USER, range.to)],
    ['getAccountsSummary 90 d', () => queries.getAccountsSummary(USER, range.from, range.to)],
    ['listAccounts', () => listAccounts(USER)],
    ['getDashboard 7 d', () => getDashboard(USER, { range: '7' })],
    ['getDashboard 30 d', () => getDashboard(USER, { range: '30' })],
    ['getDashboard 90 d', () => getDashboard(USER, { range: '90' })],
    ['getAccountDetail 90 d', () => getAccountDetail(USER, accountId, { range: '90' })],
    ['getPublishedPosts by rate', () => getPublishedPosts(USER, { sort: 'rate' })],
  ])(`%s has a median under ${LIMIT_MS} ms`, async (name, query) => {
    const times: number[] = [];
    for (let index = 0; index < WARMUP + SAMPLES; index += 1) {
      const start = performance.now();
      await query();
      if (index >= WARMUP) times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    const middle = SAMPLES / 2;
    const medianMs = ((times[middle - 1] ?? NaN) + (times[middle] ?? NaN)) / 2;
    report[name] = {
      medianMs: Number(medianMs.toFixed(1)),
      maxMs: Number((times.at(-1) ?? NaN).toFixed(1)),
    };
    // The maximum is only reported: one pause of a shared machine must not fail the suite.
    expect(medianMs).toBeLessThan(LIMIT_MS);
  });
});
