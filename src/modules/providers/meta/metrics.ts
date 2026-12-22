import { z } from 'zod';

import type { DailyAccountMetrics, TokenSet } from '../types';
import { apiGet } from './api';
import { instagramProfileSchema, metricsSchema } from './schemas';

type Metrics = z.output<typeof metricsSchema>['data'];

// Page insights: https://developers.facebook.com/docs/graph-api/reference/insights/
// Retired Page metrics and their replacements: https://developers.facebook.com/documentation/pages-api/platforminsights/page/deprecated-metrics
const PAGE_INSIGHTS = 'page_follows,page_views_total';
// https://developers.facebook.com/documentation/instagram-platform/api-reference/instagram-user/insights
const IG_INSIGHTS = 'reach';

const DAY_MS = 86_400_000;

function metricRows(data: Metrics): Map<string, Record<string, number>> {
  const rows = new Map<string, Record<string, number>>();
  for (const metric of data) {
    for (const point of metric.values) {
      if (!point.end_time || typeof point.value !== 'number') continue;
      // `end_time` is the end of the measured day, which falls on the next UTC day.
      const date = new Date(new Date(point.end_time).getTime() - DAY_MS).toISOString().slice(0, 10);
      rows.set(date, { ...rows.get(date), [metric.name]: point.value });
    }
  }
  return rows;
}

export async function fetchInstagramMetrics(
  { accessToken }: TokenSet,
  id: string,
  from: string,
  to: string,
): Promise<DailyAccountMetrics[]> {
  const { data } = await apiGet(
    `${id}/insights`,
    { metric: IG_INSIGHTS, period: 'day', metric_type: 'time_series', since: from, until: to },
    accessToken,
    metricsSchema,
  );
  const rows = metricRows(data);
  // There is no history of the follower total, so the current one goes on the day of the sync:
  // https://developers.facebook.com/docs/instagram-api/reference/ig-user
  const params = { fields: 'id,followers_count' };
  const profile = await apiGet(id, params, accessToken, instagramProfileSchema);
  if (profile.followers_count !== undefined) {
    rows.set(to, { ...rows.get(to), followers_count: profile.followers_count });
  }
  return [...rows]
    .filter(([date]) => date >= from && date <= to)
    .map(([date, row]) => ({ date, followers: row.followers_count, reach: row.reach }));
}

export async function fetchPageMetrics(
  { accessToken }: TokenSet,
  id: string,
  from: string,
  to: string,
): Promise<DailyAccountMetrics[]> {
  const { data } = await apiGet(
    `${id}/insights`,
    { metric: PAGE_INSIGHTS, period: 'day', since: from, until: to },
    accessToken,
    metricsSchema,
  );
  return [...metricRows(data)]
    .filter(([date]) => date >= from && date <= to)
    .map(([date, row]) => ({
      date,
      followers: row.page_follows,
      profileViews: row.page_views_total,
    }));
}
