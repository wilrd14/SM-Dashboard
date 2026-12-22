import { getTopPosts, listPublishedPosts } from '@/modules/metrics/posts-repository';
import {
  getAccountSeries,
  getAccountsSummary,
  getDailyTotals,
  getLastDaysRange,
  getLatestFollowers,
} from '@/modules/metrics/repository';
import type {
  AccountSummary,
  DailyMetrics,
  DailyPlatformMetrics,
  IsoDate,
  MetricValues,
  Platform,
} from '@/modules/metrics/repository';
import {
  accountIdSchema,
  parseAccountDetailParams,
  parseDashboardParams,
  parsePostsParams,
} from '@/modules/metrics/schemas';
import type {
  AccountDetailData,
  AccountSummaryWithRate,
  DashboardData,
  DashboardKpis,
  DashboardSeriesDay,
  DateRange,
  Kpi,
  PlatformDayMetrics,
  PublishedPostsData,
} from '@/modules/metrics/types';
import { appError } from '@/shared/lib/errors';
import { err, ok, type Result } from '@/shared/lib/result';

const TOP_POSTS_LIMIT = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

type MetricKey = keyof MetricValues;
type RateInput = Pick<MetricValues, 'impressions' | 'reach' | 'engagements'>;

const EMPTY_METRICS: MetricValues = {
  followers: null,
  impressions: null,
  reach: null,
  engagements: null,
  profileViews: null,
};

// Plain calendar arithmetic on `YYYY-MM-DD`; UTC avoids daylight-saving jumps.
function addDays(day: IsoDate, days: number): IsoDate {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function datesInRange(range: DateRange): IsoDate[] {
  const dates: IsoDate[] = [];
  for (let day = range.from; day <= range.to; day = addDays(day, 1)) {
    dates.push(day);
  }
  return dates;
}

/** The range of the same length that ends the day before `current` starts. */
function previousRange(current: DateRange, days: number): DateRange {
  return { from: addDays(current.from, -days), to: addDays(current.from, -1) };
}

// Null only when every value is null, so "not reported" never turns into 0.
function sumNullable(values: (number | null)[]): number | null {
  return values.reduce<number | null>(
    (total, value) => (value === null ? total : (total ?? 0) + value),
    null,
  );
}

function sumMetrics(rows: MetricValues[]): MetricValues {
  const sum = (key: MetricKey) => sumNullable(rows.map((row) => row[key]));
  return {
    followers: sum('followers'),
    impressions: sum('impressions'),
    reach: sum('reach'),
    engagements: sum('engagements'),
    profileViews: sum('profileViews'),
  };
}

/**
 * Engagement rate (PRD §15) as a 0–1 fraction. Each row (one network, or one account) uses reach,
 * or impressions when that row has no reach; rows without engagements or a base are skipped.
 */
export function engagementRate(rows: RateInput[]): number | null {
  let engagements = 0;
  let base = 0;
  for (const row of rows) {
    const denominator = row.reach ?? row.impressions;
    if (row.engagements === null || denominator === null) continue;
    engagements += row.engagements;
    base += denominator;
  }
  return base > 0 ? engagements / base : null;
}

/** Change against the previous value as a fraction (0.1 = +10 %); null if previous is 0 or null. */
export function relativeChange(value: number | null, previous: number | null): number | null {
  if (value === null || previous === null || previous === 0) return null;
  return (value - previous) / previous;
}

function kpi(value: number | null, previous: number | null): Kpi {
  return { value, previous, change: relativeChange(value, previous) };
}

function buildKpis(
  current: DailyPlatformMetrics[],
  previous: DailyPlatformMetrics[],
  followers: { current: number | null; previous: number | null },
): DashboardKpis {
  const now = sumMetrics(current);
  const before = sumMetrics(previous);
  return {
    followers: kpi(followers.current, followers.previous),
    impressions: kpi(now.impressions, before.impressions),
    reach: kpi(now.reach, before.reach),
    engagements: kpi(now.engagements, before.engagements),
    engagementRate: kpi(engagementRate(current), engagementRate(previous)),
  };
}

// Every day of the range is present so the chart has no gaps; days without data are all null.
function buildSeries(rows: DailyPlatformMetrics[], range: DateRange): DashboardSeriesDay[] {
  const byDate = new Map<IsoDate, PlatformDayMetrics[]>();
  for (const { date, ...metrics } of rows) {
    byDate.set(date, [...(byDate.get(date) ?? []), metrics]);
  }
  return datesInRange(range).map((date) => {
    const platforms = byDate.get(date) ?? [];
    return { date, total: sumMetrics(platforms), platforms };
  });
}

function fillAccountSeries(rows: DailyMetrics[], range: DateRange): DailyMetrics[] {
  const byDate = new Map(rows.map((row) => [row.date, row]));
  return datesInRange(range).map((date) => byDate.get(date) ?? { ...EMPTY_METRICS, date });
}

function withRate(account: AccountSummary): AccountSummaryWithRate {
  return { ...account, engagementRate: engagementRate([account]) };
}

/**
 * Dashboard data (RF-05): 5 KPIs against the previous range of the same length, daily series per
 * network with the day total, and one summary per account. Invalid params fall back to defaults.
 */
export async function getDashboard(userId: string, input: unknown): Promise<Result<DashboardData>> {
  const { range, platforms } = parseDashboardParams(input);
  const current = await getLastDaysRange(userId, range);
  const previous = previousRange(current, range);

  const [currentRows, previousRows, followers, previousFollowers, accounts] = await Promise.all([
    getDailyTotals(userId, current.from, current.to, platforms),
    getDailyTotals(userId, previous.from, previous.to, platforms),
    getLatestFollowers(userId, current.to, platforms),
    getLatestFollowers(userId, previous.to, platforms),
    getAccountsSummary(userId, current.from, current.to, platforms),
  ]);

  return ok({
    range,
    platforms,
    current,
    previous,
    kpis: buildKpis(currentRows, previousRows, {
      current: followers,
      previous: previousFollowers,
    }),
    series: buildSeries(currentRows, current),
    accounts: accounts.map(withRate),
  });
}

/**
 * Account detail (RF-06): daily series and the 5 posts with the best rate in the range.
 * An unknown id or another user's account gives NOT_FOUND.
 */
export async function getAccountDetail(
  userId: string,
  accountId: string,
  input: unknown,
): Promise<Result<AccountDetailData>> {
  const notFound = err<AccountDetailData>(appError('NOT_FOUND', 'Cuenta no encontrada'));
  const id = accountIdSchema.safeParse(accountId);
  if (!id.success) return notFound;

  const { range } = parseAccountDetailParams(input);
  const current = await getLastDaysRange(userId, range);
  const accounts = await getAccountsSummary(userId, current.from, current.to);
  const account = accounts.find((item) => item.accountId === id.data);
  if (!account) return notFound;

  const [series, topPosts] = await Promise.all([
    getAccountSeries(userId, account.accountId, current.from, current.to),
    getTopPosts(userId, account.accountId, current.from, current.to, TOP_POSTS_LIMIT),
  ]);

  return ok({
    range,
    current,
    account: withRate(account),
    series: fillAccountSeries(series, current),
    topPosts,
  });
}

export type MetricsExportRow = DailyMetrics &
  Pick<AccountSummaryWithRate, 'platform' | 'displayName' | 'engagementRate'>;

/** CSV export rows (RF-12): one per account and day of the range, days without data included. */
export async function getMetricsExport(
  userId: string,
  range: DateRange,
  platforms: Platform[],
): Promise<MetricsExportRow[]> {
  const accounts = await getAccountsSummary(userId, range.from, range.to, platforms);
  const rows = await Promise.all(
    accounts.map(async ({ accountId, platform, displayName }) => {
      const series = await getAccountSeries(userId, accountId, range.from, range.to);
      return fillAccountSeries(series, range).map((day) => ({
        ...day,
        platform,
        displayName,
        engagementRate: engagementRate([day]),
      }));
    }),
  );
  return rows.flat();
}

/**
 * Post list (RF-07): 25 per page, sortable by date or rate, filtered by network and account.
 * Invalid params fall back to all networks, all accounts, newest first and page 1.
 */
export async function getPublishedPosts(
  userId: string,
  input: unknown,
): Promise<Result<PublishedPostsData>> {
  const { platforms, accountId, sort, page } = parsePostsParams(input);
  const posts = await listPublishedPosts(
    userId,
    { platforms, accountId: accountId ?? undefined },
    sort,
    page,
  );
  return ok({ ...posts, platforms, accountId, sort });
}
