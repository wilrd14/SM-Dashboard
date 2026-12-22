import type { z } from 'zod';

import type { DailyAccountMetrics } from '../types';
import {
  addDays,
  apiGet,
  dailyIntervals,
  dayStart,
  encoded,
  optionalData,
  organizationUrn,
  utcDay,
} from './api';
import { fetchFollowerCount } from './organizations';
import { pageStatisticsSchema, shareStatisticsSchema } from './schemas';

// Both statistics endpoints keep a rolling window of 12 months.
// https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/share-statistics
const SHARE_STATISTICS_PATH = '/organizationalEntityShareStatistics';
// https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/page-statistics
const PAGE_STATISTICS_PATH = '/organizationPageStatistics';

type ShareStats = z.output<
  typeof shareStatisticsSchema
>['elements'][number]['totalShareStatistics'];

/** Organic clicks, likes, comments and shares, the parts LinkedIn counts in its engagement rate. */
export function engagementsOf(stats: ShareStats): number | undefined {
  const { clickCount, likeCount, commentCount, shareCount } = stats;
  if (
    clickCount === undefined ||
    likeCount === undefined ||
    commentCount === undefined ||
    shareCount === undefined
  ) {
    return undefined;
  }
  return clickCount + likeCount + commentCount + shareCount;
}

function row(rows: Map<string, DailyAccountMetrics>, date: string): DailyAccountMetrics {
  const existing = rows.get(date) ?? { date };
  rows.set(date, existing);
  return existing;
}

async function addShareStatistics(
  rows: Map<string, DailyAccountMetrics>,
  accessToken: string,
  urn: string,
  from: string,
  to: string,
): Promise<void> {
  // The end of the share statistics range is exclusive, so it is the start of the next day.
  const interval = dailyIntervals(dayStart(from), addDays(dayStart(to), 1));
  const query = `q=organizationalEntity&organizationalEntity=${encoded(urn)}&timeIntervals=${interval}`;
  const { elements } = await apiGet(
    SHARE_STATISTICS_PATH,
    query,
    accessToken,
    shareStatisticsSchema,
  );
  for (const { timeRange, totalShareStatistics: stats } of elements) {
    const date = timeRange && utcDay(timeRange.start);
    if (!date || date < from || date > to) {
      continue;
    }
    const day = row(rows, date);
    day.impressions = stats.impressionCount;
    day.reach = stats.uniqueImpressionsCount ?? stats.uniqueImpressionsCounts;
    day.engagements = engagementsOf(stats);
  }
}

async function addPageStatistics(
  rows: Map<string, DailyAccountMetrics>,
  accessToken: string,
  urn: string,
  from: string,
  to: string,
): Promise<void> {
  // Here the start is exclusive and the end inclusive, so the range starts the day before `from`.
  const interval = dailyIntervals(addDays(dayStart(from), -1), addDays(dayStart(to), 1) - 1);
  const query = `q=organization&organization=${encoded(urn)}&timeIntervals=${interval}`;
  const { elements } = await apiGet(PAGE_STATISTICS_PATH, query, accessToken, pageStatisticsSchema);
  for (const { timeRange, totalPageStatistics } of elements) {
    const date = timeRange && utcDay(timeRange.start);
    const views = totalPageStatistics?.views?.allPageViews?.pageViews;
    if (!date || date < from || date > to || views === undefined) {
      continue;
    }
    row(rows, date).profileViews = views;
  }
}

/**
 * Daily organic statistics of the page. Time-bound follower statistics give only the gains of
 * each day, so the current follower total goes on the day the sync started.
 * https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/follower-statistics
 */
export async function fetchDailyMetrics(
  accessToken: string,
  externalId: string,
  from: string,
  to: string,
): Promise<DailyAccountMetrics[]> {
  const urn = organizationUrn(externalId);
  const rows = new Map<string, DailyAccountMetrics>();
  await addShareStatistics(rows, accessToken, urn, from, to);
  await optionalData(addPageStatistics(rows, accessToken, urn, from, to));
  const followers = await optionalData(fetchFollowerCount(accessToken, externalId));
  if (followers !== undefined) {
    row(rows, to).followers = followers;
  }
  return [...rows.values()].sort((a, b) => a.date.localeCompare(b.date));
}
