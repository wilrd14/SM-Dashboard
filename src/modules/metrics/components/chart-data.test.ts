import { describe, expect, it } from 'vitest';

import {
  activeHighlight,
  chartPlatforms,
  defaultHighlight,
  hasChartData,
  networkLabel,
  toChartRows,
  trendOf,
} from '@/modules/metrics/components/chart-data';
import type { DashboardSeriesDay } from '@/modules/metrics/types';

const metrics = (impressions: number | null) => ({
  followers: null,
  impressions,
  reach: null,
  engagements: null,
  profileViews: null,
});

const series: DashboardSeriesDay[] = [
  {
    date: '2026-12-01',
    total: metrics(30),
    platforms: [
      { platform: 'x', ...metrics(10) },
      { platform: 'instagram', ...metrics(20) },
    ],
  },
  { date: '2026-12-02', total: metrics(null), platforms: [] },
];

describe('toChartRows', () => {
  it('puts one value per network and null for missing days', () => {
    expect(toChartRows(series, 'impressions', ['instagram', 'x'])).toEqual([
      { date: '2026-12-01', instagram: 20, x: 10 },
      { date: '2026-12-02', instagram: null, x: null },
    ]);
  });
});

describe('chartPlatforms', () => {
  it('lists the networks with data in the canonical order', () => {
    expect(chartPlatforms(series, 'impressions')).toEqual(['instagram', 'x']);
  });

  it('leaves out the networks without data in the metric and keeps a reported zero', () => {
    const day: DashboardSeriesDay = {
      date: '2026-12-01',
      total: metrics(0),
      platforms: [
        { platform: 'youtube', ...metrics(0) },
        { platform: 'tiktok', ...metrics(null), followers: 50 },
      ],
    };
    expect(chartPlatforms([day], 'impressions')).toEqual(['youtube']);
    expect(chartPlatforms([day], 'followers')).toEqual(['tiktok']);
    expect(chartPlatforms([day], 'reach')).toEqual([]);
  });
});

describe('hasChartData', () => {
  it('is false when every value is null', () => {
    expect(hasChartData(toChartRows(series, 'reach', ['instagram', 'x']), ['instagram', 'x'])).toBe(
      false,
    );
  });

  it('is true with at least one value', () => {
    expect(
      hasChartData(toChartRows(series, 'impressions', ['instagram', 'x']), ['instagram', 'x']),
    ).toBe(true);
  });
});

describe('defaultHighlight', () => {
  it('picks the network with the most followers', () => {
    const accounts = [
      { platform: 'x' as const, followers: 500 },
      { platform: 'instagram' as const, followers: 300 },
      { platform: 'instagram' as const, followers: 300 },
    ];
    expect(defaultHighlight(accounts, ['instagram', 'x'])).toBe('instagram');
  });

  it('falls back to the first charted network without followers', () => {
    expect(defaultHighlight([], ['facebook', 'x'])).toBe('facebook');
  });

  it('ignores networks that are not on the chart', () => {
    const accounts = [{ platform: 'youtube' as const, followers: 900 }];
    expect(defaultHighlight(accounts, ['x'])).toBe('x');
  });
});

describe('activeHighlight', () => {
  const accounts = [
    { platform: 'tiktok' as const, followers: 50 },
    { platform: 'youtube' as const, followers: 7 },
  ];

  it('picks the default again for every metric until the user chooses', () => {
    expect(activeHighlight(null, accounts, ['youtube'])).toBe('youtube');
    expect(activeHighlight(null, accounts, ['tiktok', 'youtube'])).toBe('tiktok');
    expect(activeHighlight(null, accounts, [])).toBeNull();
  });

  it('keeps the choice of the user only while that network is charted', () => {
    expect(activeHighlight('youtube', accounts, ['tiktok', 'youtube'])).toBe('youtube');
    expect(activeHighlight('tiktok', accounts, ['youtube'])).toBe('youtube');
  });
});

describe('trendOf', () => {
  it('compares the second half of the range with the first', () => {
    expect(trendOf([10, 10, 20, 20])).toBe('up');
    expect(trendOf([20, 20, 10, 10])).toBe('down');
    expect(trendOf([10, 10, 10, 10.2])).toBe('flat');
  });

  it('is flat without data', () => {
    expect(trendOf([null, null])).toBe('flat');
  });
});

describe('networkLabel', () => {
  it('marks as estimated only the impressions of the networks that do not give them', () => {
    expect(networkLabel('tiktok', 'impressions')).toBe('TikTok (estimado)');
    expect(networkLabel('youtube', 'impressions')).toBe('YouTube');
    for (const metric of ['followers', 'reach', 'engagements'] as const) {
      expect(networkLabel('tiktok', metric)).toBe('TikTok');
    }
  });
});
