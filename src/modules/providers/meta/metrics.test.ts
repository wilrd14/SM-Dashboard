import { describe, expect, it, vi } from 'vitest';

import { logger } from '@/shared/lib/logger';

import { facebookProvider, instagramProvider } from '.';
import insights from './__fixtures__/insights.json';
import follows from './__fixtures__/page-follows.json';
import mediaViews from './__fixtures__/page-media-view.json';
import views from './__fixtures__/page-views-total.json';
import { callsTo, failure, reply, setupFakeMeta, TOKENS } from './test-helpers';

vi.mock('@/shared/config/env', async () => {
  const { env } = await import('./test-helpers');
  return { getEnv: () => env.current };
});

function instagramMetrics(from = '2026-03-18', to = '2026-03-20') {
  return instagramProvider.fetchDailyMetrics(TOKENS, 'ig-1', from, to);
}

// The United States change to daylight saving time on 8 March, so days end at 08:00 and then 07:00.
function pageMetrics(from = '2026-03-07', to = '2026-03-09') {
  return facebookProvider.fetchDailyMetrics(TOKENS, 'page-1', from, to);
}

function unix(day: string): string {
  return String(Date.parse(day) / 1000);
}

function insightsParams(call = 0) {
  return Object.fromEntries(callsTo('/insights')[call]?.url.searchParams ?? []);
}

setupFakeMeta();

describe('Instagram daily metrics', () => {
  it('dates each value on its end_time, from the first to the last day asked for', async () => {
    expect(await instagramMetrics()).toEqual([
      { date: '2026-03-18', reach: 40 },
      { date: '2026-03-19', reach: 41 },
      { date: '2026-03-20', reach: 42, followers: 123 },
    ]);
  });

  it('drops only the days without a number', async () => {
    const [first, , ...rest] = insights.data[0]?.values ?? [];
    const end_time = '2026-03-19T07:00:00+0000';
    const values = [first, { value: null, end_time }, { end_time }, null, ...rest];
    reply('/insights', { body: { data: [{ name: 'reach', values }] } });
    expect(await instagramMetrics()).toEqual([
      { date: '2026-03-18', reach: 40 },
      { date: '2026-03-20', reach: 42, followers: 123 },
    ]);
  });

  it('asks up to the day after the last one, to include its value', async () => {
    await instagramMetrics('2026-02-22', '2026-02-28');
    expect(insightsParams()).toEqual({
      metric: 'reach',
      metric_type: 'time_series',
      period: 'day',
      since: unix('2026-02-22'),
      until: unix('2026-03-01'),
    });
  });

  it('dates the followers on the last day even without reach for it', async () => {
    reply('/insights', { body: { data: [] } });
    expect(await instagramMetrics()).toEqual([{ date: '2026-03-20', followers: 123 }]);
  });

  it('leaves the followers out when Meta does not give them', async () => {
    reply('/ig-1', { body: { id: 'ig-1' } });
    const result = await instagramMetrics();
    expect(result).toHaveLength(3);
    expect(result.map(({ followers }) => followers)).toEqual([undefined, undefined, undefined]);
  });
});

describe('Page daily metrics', () => {
  it('dates each value on the day that ended, from the first to the last day asked for', async () => {
    reply('page_follows', { body: follows });
    reply('page_views_total', { body: views });
    reply('page_media_view', { body: mediaViews });
    expect(await pageMetrics()).toEqual([
      { date: '2026-03-07', followers: 11, impressions: 0, profileViews: 61 },
      { date: '2026-03-08', followers: 12, impressions: 5, profileViews: 62 },
      { date: '2026-03-09', followers: 13, impressions: 6, profileViews: 63 },
    ]);
    expect(insightsParams()).toMatchObject({
      since: unix('2026-03-07'),
      until: unix('2026-03-10'),
    });
  });
});

describe('Page metrics that fail', () => {
  const refused = { status: 400, body: { error: { code: 100 } } };

  it('keeps the views when Meta has retired the follows', async () => {
    reply('page_follows', refused);
    reply('page_views_total', { body: views });
    expect(await pageMetrics('2026-03-09', '2026-03-09')).toEqual([
      { date: '2026-03-09', followers: undefined, profileViews: 63 },
    ]);
  });

  it('keeps the follows when Meta has retired the views', async () => {
    reply('page_follows', { body: follows });
    reply('page_views_total', refused);
    expect(await pageMetrics('2026-03-09', '2026-03-09')).toEqual([
      { date: '2026-03-09', followers: 13, profileViews: undefined },
    ]);
  });

  it('keeps the other metrics when Meta refuses the media views', async () => {
    reply('page_follows', { body: follows });
    reply('page_views_total', { body: views });
    reply('page_media_view', refused);
    expect(await pageMetrics('2026-03-09', '2026-03-09')).toEqual([
      { date: '2026-03-09', followers: 13, impressions: undefined, profileViews: 63 },
    ]);
    expect(vi.mocked(logger.warn).mock.calls).toEqual([
      ['Page metric left out', { metric: 'page_media_view', reason: 'HTTP 400 code:100' }],
    ]);
  });

  it.each([
    ['Instagram', instagramMetrics],
    ['Page', pageMetrics],
  ])('fails when the %s answers have no `data`', async (_, fetchMetrics) => {
    reply('/insights', { body: {} });
    expect(await failure(fetchMetrics())).toMatchObject({
      kind: 'permanent',
      message: 'Unexpected response from Meta',
    });
  });

  it('fails when Meta refuses all of them', async () => {
    reply('/insights', refused);
    expect((await failure(pageMetrics())).kind).toBe('permanent');
  });

  it.each([
    ['auth', { status: 400, body: { error: { code: 190 } } }],
    ['rate_limited', { status: 400, body: { error: { code: 4 } } }],
    ['temporary', { body: '<html>' }],
    ['temporary', { status: 400, body: { error: { code: 2 } } }],
  ])('passes on a failure of kind %s in only one metric', async (kind, answer) => {
    reply('page_follows', { body: follows });
    reply('page_views_total', answer);
    expect((await failure(pageMetrics())).kind).toBe(kind);
  });
});

describe.each([
  { platform: 'instagram', fetchMetrics: instagramMetrics, metrics: ['reach'] },
  {
    platform: 'facebook',
    fetchMetrics: pageMetrics,
    metrics: ['page_follows', 'page_views_total', 'page_media_view'],
  },
])('$platform ranges', ({ fetchMetrics, metrics }) => {
  const DAY = 86_400;

  function ranges(metric: string) {
    return callsTo('/insights')
      .map(({ url }) => url.searchParams)
      .filter((params) => params.get('metric') === metric)
      .map((params) => [Number(params.get('since')), Number(params.get('until'))] as const);
  }

  // Answers the days that end on any date from `since` to `until`, so the borders come twice.
  function replyWithDays(): void {
    reply('/insights', ({ searchParams }) => {
      const values = [];
      for (
        let t = Number(searchParams.get('since'));
        t <= Number(searchParams.get('until'));
        t += DAY
      )
        values.push({ value: t / DAY, end_time: new Date((t + 7 * 3600) * 1000).toISOString() });
      return { body: { data: [{ name: searchParams.get('metric'), values }] } };
    });
  }

  it('reads 90 days in ranges of at most 30, without gaps or repeated days', async () => {
    replyWithDays();
    const result = await fetchMetrics('2026-01-01', '2026-03-31');
    expect(result.map(({ date }) => date)).toEqual(
      Array.from({ length: 90 }, (_, day) =>
        new Date(Date.UTC(2026, 0, 1 + day)).toISOString().slice(0, 10),
      ),
    );
    for (const metric of metrics) {
      const asked = ranges(metric);
      expect(asked).toHaveLength(3);
      expect(asked[0]?.[0]).toBe(Number(unix('2026-01-01')));
      expect(asked.at(-1)?.[1]).toBe(Number(unix('2026-04-01')));
      asked.forEach(([since, until], index) => {
        expect(until - since).toBeLessThanOrEqual(30 * DAY);
        if (index > 0) expect(since).toBe(asked[index - 1]?.[1]);
      });
    }
  });

  it('reads 7 days with one request per metric', async () => {
    replyWithDays();
    expect(await fetchMetrics('2026-03-14', '2026-03-20')).toHaveLength(7);
    for (const metric of metrics) expect(ranges(metric)).toHaveLength(1);
  });
});

it('drops a whole Page metric when Meta refuses one of its ranges', async () => {
  reply('page_follows', { body: follows }, { status: 400, body: { error: { code: 100 } } });
  reply('page_views_total', { body: views });
  const result = await pageMetrics('2026-01-01', '2026-03-31');
  expect(result.length).toBeGreaterThan(0);
  expect(result.every(({ followers }) => followers === undefined)).toBe(true);
});
