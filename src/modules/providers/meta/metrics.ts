import { z } from 'zod';

import { ProviderError, type DailyAccountMetrics, type TokenSet } from '../types';
import { apiGet, unlessPermanent } from './api';
import { instagramProfileSchema, metricsSchema } from './schemas';

type Metrics = z.output<typeof metricsSchema>['data'];

// Page insights: https://developers.facebook.com/docs/graph-api/reference/insights/
// Retired Page metrics and their replacements: https://developers.facebook.com/documentation/pages-api/platforminsights/page/deprecated-metrics
const PAGE_INSIGHTS = ['page_follows', 'page_views_total'];
// https://developers.facebook.com/documentation/instagram-platform/api-reference/instagram-user/insights
const IG_INSIGHTS = 'reach';

const DAY_MS = 86_400_000;

function addDays(date: Date, days: number): string {
  return new Date(date.getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/** Meta dates a value at the end of its day, so the value of `to` ends on the day after. */
function dayRange(from: string, to: string) {
  return { period: 'day', since: from, until: addDays(new Date(to), 1) };
}

function metricRows(data: Metrics): Map<string, Record<string, number>> {
  const rows = new Map<string, Record<string, number>>();
  for (const metric of data) {
    for (const point of metric.values) {
      if (!point.end_time || typeof point.value !== 'number') continue;
      const date = addDays(point.end_time, -1);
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
    { ...dayRange(from, to), metric: IG_INSIGHTS, metric_type: 'time_series' },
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
  // One request each: Meta retires Page metrics, and one it no longer knows fails the whole request.
  const answers = await Promise.all(
    PAGE_INSIGHTS.map((metric) => {
      const params = { ...dayRange(from, to), metric };
      const request = apiGet(`${id}/insights`, params, accessToken, metricsSchema);
      return unlessPermanent(request, (error) => error);
    }),
  );
  const refusals = answers.filter((answer) => answer instanceof ProviderError);
  if (refusals.length === PAGE_INSIGHTS.length) throw refusals[0];
  const data = answers.flatMap((answer) => (answer instanceof ProviderError ? [] : answer.data));
  return [...metricRows(data)]
    .filter(([date]) => date >= from && date <= to)
    .map(([date, row]) => ({
      date,
      followers: row.page_follows,
      profileViews: row.page_views_total,
    }));
}
