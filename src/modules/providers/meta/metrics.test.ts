import { describe, expect, it, vi } from 'vitest';

import { facebookProvider, instagramProvider } from '.';
import follows from './__fixtures__/page-follows.json';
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

function insightsParams(call = 0) {
  return Object.fromEntries(callsTo('/insights')[call]?.url.searchParams ?? []);
}

setupFakeMeta();

describe('Instagram daily metrics', () => {
  it('dates each value on the day that ended, from the first to the last day asked for', async () => {
    expect(await instagramMetrics()).toEqual([
      { date: '2026-03-18', reach: 41 },
      { date: '2026-03-19', reach: 42 },
      { date: '2026-03-20', reach: 43, followers: 123 },
    ]);
  });

  it('asks up to the day after the last one, when its value ends', async () => {
    await instagramMetrics('2026-02-22', '2026-02-28');
    expect(insightsParams()).toEqual({
      metric: 'reach',
      metric_type: 'time_series',
      period: 'day',
      since: '2026-02-22',
      until: '2026-03-01',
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
    expect(await pageMetrics()).toEqual([
      { date: '2026-03-07', followers: 11, profileViews: 61 },
      { date: '2026-03-08', followers: 12, profileViews: 62 },
      { date: '2026-03-09', followers: 13, profileViews: 63 },
    ]);
    expect(insightsParams()).toMatchObject({ since: '2026-03-07', until: '2026-03-10' });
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

  it('fails when Meta refuses both', async () => {
    reply('/insights', refused);
    expect((await failure(pageMetrics())).kind).toBe('permanent');
  });

  it.each([
    ['auth', { status: 400, body: { error: { code: 190 } } }],
    ['rate_limited', { status: 400, body: { error: { code: 4 } } }],
    ['temporary', { body: '<html>' }],
  ])('passes on a failure of kind %s in only one metric', async (kind, answer) => {
    reply('page_follows', { body: follows });
    reply('page_views_total', answer);
    expect((await failure(pageMetrics())).kind).toBe(kind);
  });
});
