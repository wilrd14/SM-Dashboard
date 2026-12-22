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

// Not documented: Instagram is known to refuse longer ranges, still to be checked with a real
// account. Pages allow 90 days, but share the limit to keep a single path.
const MAX_RANGE_MS = 30 * DAY_MS;

/** Daily values from `from` to `to`, in as many requests as the range limit needs. */
async function fetchDailyValues(
  accessToken: string,
  id: string,
  metricParams: Record<string, string>,
  from: string,
  to: string,
): Promise<Metrics> {
  // The `end_time` of the value of `to` is during `to` in Instagram and on the day after in Pages.
  const end = Date.parse(to) + DAY_MS;
  const requests = [];
  for (let start = Date.parse(from); start < end; start += MAX_RANGE_MS) {
    const params = {
      ...metricParams,
      period: 'day',
      since: String(start / 1000),
      until: String(Math.min(start + MAX_RANGE_MS, end) / 1000),
    };
    requests.push(apiGet(`${id}/insights`, params, accessToken, metricsSchema));
  }
  return (await Promise.all(requests)).flatMap(({ data }) => data);
}

/** Values by day, `offsetMs` before their `end_time`. A value that two ranges share is kept once. */
function metricRows(data: Metrics, offsetMs: number): Map<string, Record<string, number>> {
  const rows = new Map<string, Record<string, number>>();
  for (const metric of data) {
    for (const point of metric.values) {
      if (!point?.end_time) continue;
      const date = new Date(point.end_time.getTime() - offsetMs).toISOString().slice(0, 10);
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
  const reach = { metric: IG_INSIGHTS, metric_type: 'time_series' };
  // Not documented, checked with a real account: unlike in Pages, `end_time` is on the day it counts.
  const rows = metricRows(await fetchDailyValues(accessToken, id, reach, from, to), 0);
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
  // Each on its own: Meta retires Page metrics, and one it no longer knows fails the whole request.
  const answers = await Promise.all(
    PAGE_INSIGHTS.map((metric) =>
      unlessPermanent(fetchDailyValues(accessToken, id, { metric }, from, to), (error) => error),
    ),
  );
  const refusals = answers.filter((answer) => answer instanceof ProviderError);
  if (refusals.length === PAGE_INSIGHTS.length) throw refusals[0];
  const data = answers.flatMap((answer) => (answer instanceof ProviderError ? [] : answer));
  return [...metricRows(data, DAY_MS)]
    .filter(([date]) => date >= from && date <= to)
    .map(([date, row]) => ({
      date,
      followers: row.page_follows,
      profileViews: row.page_views_total,
    }));
}
