import { z } from 'zod';

import { logger } from '@/shared/lib/logger';

import { ProviderError, type DailyAccountMetrics, type TokenSet } from '../types';
import { apiGet, inBatches, unlessPermanent } from './api';
import { instagramProfileSchema, metricsSchema } from './schemas';

type Metrics = z.output<typeof metricsSchema>['data'];

// Page insights: https://developers.facebook.com/docs/graph-api/reference/insights/
// Retired Page metrics and their replacements: https://developers.facebook.com/documentation/pages-api/platforminsights/page/deprecated-metrics
const PAGE_INSIGHTS = ['page_follows', 'page_views_total', 'page_media_view'];
// https://developers.facebook.com/documentation/instagram-platform/api-reference/instagram-user/insights
const IG_INSIGHTS = 'reach';
// These two have no time series, only the total of a range.
const IG_TOTALS = 'views,total_interactions';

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

/**
 * Views and interactions by day, one request each: 90 on the first sync and 7 on the others.
 * When Meta refuses them for good, the days not read yet are left out.
 */
async function fetchInstagramTotals(accessToken: string, id: string, from: string, to: string) {
  const days: number[] = [];
  for (let day = Date.parse(from); day <= Date.parse(to); day += DAY_MS) days.push(day);
  let refusal: ProviderError | undefined;
  const totals = await inBatches(days, async (day) => {
    if (refusal) return [];
    // A total adds up every `end_time` in the range, at 07:00Z or 08:00Z, so this has only one.
    const params = {
      metric: IG_TOTALS,
      metric_type: 'total_value',
      period: 'day',
      since: String(day / 1000),
      until: String((day + DAY_MS) / 1000),
    };
    const request = apiGet(`${id}/insights`, params, accessToken, metricsSchema);
    const { data } = await unlessPermanent(request, (error) => {
      refusal = error;
      return { data: [] };
    });
    const date = new Date(day).toISOString().slice(0, 10);
    return data.map(({ name, total_value }) => ({ date, name, value: total_value?.value }));
  });
  if (refusal) {
    logger.warn('Instagram daily views and interactions left out', { reason: refusal.message });
  }
  return totals.flat();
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
  for (const { date, name, value } of await fetchInstagramTotals(accessToken, id, from, to)) {
    if (value !== undefined) rows.set(date, { ...rows.get(date), [name]: value });
  }
  // There is no history of the follower total, so the current one goes on the day of the sync:
  // https://developers.facebook.com/docs/instagram-api/reference/ig-user
  const params = { fields: 'id,followers_count' };
  const profile = await apiGet(id, params, accessToken, instagramProfileSchema);
  if (profile.followers_count !== undefined) {
    rows.set(to, { ...rows.get(to), followers_count: profile.followers_count });
  }
  return [...rows]
    .filter(([date]) => date >= from && date <= to)
    .map(([date, row]) => ({
      date,
      followers: row.followers_count,
      impressions: row.views,
      reach: row.reach,
      engagements: row.total_interactions,
    }));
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
  const data = answers.flatMap((answer, index) => {
    if (!(answer instanceof ProviderError)) return answer;
    logger.warn('Page metric left out', { metric: PAGE_INSIGHTS[index], reason: answer.message });
    return [];
  });
  return [...metricRows(data, DAY_MS)]
    .filter(([date]) => date >= from && date <= to)
    .map(([date, row]) => ({
      date,
      followers: row.page_follows,
      impressions: row.page_media_view,
      profileViews: row.page_views_total,
    }));
}
