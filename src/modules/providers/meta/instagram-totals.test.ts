import { describe, expect, it, vi } from 'vitest';

import { logger } from '@/shared/lib/logger';

import { instagramProvider } from '.';
import totals from './__fixtures__/ig-daily-totals.json';
import { calls, failure, reply, setupFakeMeta, TOKENS } from './test-helpers';

vi.mock('@/shared/config/env', async () => {
  const { env } = await import('./test-helpers');
  return { getEnv: () => env.current };
});

const TOTALS = 'views,total_interactions';
const REFUSED = { status: 400, body: { error: { code: 100, message: 'private text' } } };

function fetchMetrics(from: string, to: string) {
  return instagramProvider.fetchDailyMetrics(TOKENS, 'ig-1', from, to);
}

function unix(date: string): number {
  return Date.parse(date) / 1000;
}

function totalsCalls() {
  return calls
    .map(({ url }) => Object.fromEntries(url.searchParams))
    .filter(({ metric }) => metric === TOTALS);
}

function dayOf(url: URL): string {
  return new Date(Number(url.searchParams.get('since')) * 1000).toISOString().slice(0, 10);
}

function totalsBody(views: unknown, interactions: unknown) {
  return {
    body: {
      data: [
        { name: 'views', period: 'day', total_value: views },
        { name: 'total_interactions', period: 'day', total_value: interactions },
      ],
    },
  };
}

/** Like Meta: the total adds up the days whose `end_time` is from `since` to `until`, both included. */
function replyWithDays(days: Record<string, number>): void {
  reply('/insights', {
    body: {
      data: [
        {
          name: 'reach',
          period: 'day',
          values: Object.entries(days).map(([end_time, value]) => ({ value, end_time })),
        },
      ],
    },
  });
  reply(TOTALS, ({ searchParams }) => {
    const sum = Object.entries(days)
      .filter(([end]) => unix(end) >= Number(searchParams.get('since')))
      .filter(([end]) => unix(end) <= Number(searchParams.get('until')))
      .reduce((total, [, value]) => total + value, 0);
    return totalsBody({ value: sum * 10 }, { value: sum * 100 });
  });
}

setupFakeMeta();

describe('Instagram daily views and interactions', () => {
  it('asks for each day on its own, from 00:00Z to 00:00Z of the next one', async () => {
    reply(TOTALS, { body: totals });
    const result = await fetchMetrics('2026-02-27', '2026-03-01');
    expect(totalsCalls()).toEqual(
      [
        ['2026-02-27', '2026-02-28'],
        ['2026-02-28', '2026-03-01'],
        ['2026-03-01', '2026-03-02'],
      ].map(([since = '', until = '']) => ({
        metric: TOTALS,
        metric_type: 'total_value',
        period: 'day',
        since: String(unix(since)),
        until: String(unix(until)),
      })),
    );
    expect(result).toHaveLength(3);
    for (const day of result) expect(day).toMatchObject({ impressions: 310, engagements: 25 });
  });

  // The United States change to daylight saving time on 8 March.
  it.each([
    ['winter', '08:00', ['2026-01-13', '2026-01-14', '2026-01-15']],
    ['summer', '07:00', ['2026-07-13', '2026-07-14', '2026-07-15']],
  ])('puts the three values of an end_time on its date, in %s', async (_, time, dates) => {
    const [first = '', second = '', third = ''] = dates;
    replyWithDays({
      [`${first}T${time}:00+0000`]: 1,
      [`${second}T${time}:00+0000`]: 0,
      [`${third}T${time}:00+0000`]: 3,
    });
    expect(await fetchMetrics(first, third)).toEqual([
      { date: first, reach: 1, impressions: 10, engagements: 100 },
      { date: second, reach: 0, impressions: 0, engagements: 0 },
      { date: third, reach: 3, impressions: 30, engagements: 300, followers: 123 },
    ]);
  });

  it('leaves a missing or invalid total undefined, never 0', async () => {
    reply('/insights', { body: { data: [] } });
    reply(
      TOTALS,
      totalsBody({ value: 0 }, undefined),
      totalsBody({ value: '7' }, { value: 5 }),
      totalsBody({}, null),
      { body: { data: [] } },
    );
    expect(await fetchMetrics('2026-03-17', '2026-03-20')).toStrictEqual(
      [
        { date: '2026-03-17', impressions: 0 },
        { date: '2026-03-18', engagements: 5 },
        { date: '2026-03-20', followers: 123 },
      ].map((day) => ({
        followers: undefined,
        impressions: undefined,
        reach: undefined,
        engagements: undefined,
        ...day,
      })),
    );
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('reads 90 days without gaps or repeated days, at most 5 requests at a time', async () => {
    reply(TOTALS, { body: totals });
    const answer = fetch;
    let running = 0;
    let most = 0;
    vi.stubGlobal('fetch', async (url: URL, init?: RequestInit) => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 0));
      running -= 1;
      return answer(url, init);
    });
    const result = await fetchMetrics('2026-01-01', '2026-03-31');
    const days = Array.from({ length: 90 }, (_, day) =>
      new Date(Date.UTC(2026, 0, 1 + day)).toISOString().slice(0, 10),
    );
    expect(result.map(({ date }) => date).sort()).toEqual(days);
    expect(result.every(({ impressions }) => impressions === 310)).toBe(true);
    expect(totalsCalls().map(({ since }) => Number(since))).toEqual(days.map(unix));
    expect(most).toBe(5);
  });
});

describe('Instagram daily views and interactions that fail', () => {
  function failOn(day: string, answer: { status: number; body: unknown }): void {
    reply(TOTALS, (url) => (dayOf(url) === day ? answer : { body: totals }));
  }

  it('keeps reach and followers when Meta refuses, warns once and stops asking', async () => {
    reply(TOTALS, REFUSED);
    expect(await fetchMetrics('2026-03-01', '2026-03-20')).toEqual([
      { date: '2026-03-18', reach: 40 },
      { date: '2026-03-19', reach: 41 },
      { date: '2026-03-20', reach: 42, followers: 123 },
    ]);
    expect(totalsCalls()).toHaveLength(5);
    expect(vi.mocked(logger.warn).mock.calls).toEqual([
      ['Instagram daily views and interactions left out', { reason: 'HTTP 400 code:100' }],
    ]);
  });

  it('keeps the days read before a refusal', async () => {
    failOn('2026-03-08', REFUSED);
    const result = await fetchMetrics('2026-03-01', '2026-03-20');
    const read = result.filter(({ impressions }) => impressions !== undefined);
    expect(read.map(({ date }) => date)).toEqual(
      ['01', '02', '03', '04', '05', '06', '07', '09', '10'].map((day) => `2026-03-${day}`),
    );
    expect(totalsCalls()).toHaveLength(10);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it.each([
    [2, 'temporary'],
    [4, 'rate_limited'],
    [190, 'auth'],
  ])('fails the sync on code %i in a single day', async (code, kind) => {
    failOn('2026-03-19', { status: 400, body: { error: { code } } });
    expect((await failure(fetchMetrics('2026-03-14', '2026-03-20'))).kind).toBe(kind);
  });

  it('fails the sync on a passing failure even if another day is refused', async () => {
    reply(TOTALS, REFUSED, { status: 400, body: { error: { code: 2 } } });
    expect((await failure(fetchMetrics('2026-03-14', '2026-03-20'))).kind).toBe('temporary');
  });
});
