import type {
  AccountSummary,
  DailyMetrics,
  IsoDate,
  MetricValues,
  Platform,
} from '@/modules/metrics/repository';
import type { PostPage, PostSort, PostWithMetrics } from '@/modules/metrics/posts-repository';

export type RangeDays = 7 | 30 | 90;

/** Inclusive calendar range in the user's time zone. */
export type DateRange = { from: IsoDate; to: IsoDate };

/**
 * One KPI: value of the selected range, value of the previous range of the same length and the
 * change as a fraction (0.1 = +10 %). `null` means "No disponible"; `change` is also `null` when
 * the previous value is 0 or missing.
 */
export type Kpi = {
  value: number | null;
  previous: number | null;
  change: number | null;
};

export type DashboardKpis = {
  followers: Kpi;
  impressions: Kpi;
  reach: Kpi;
  engagements: Kpi;
  /** Engagements ÷ reach (÷ impressions without reach) as a 0–1 fraction; the UI shows it as %. */
  engagementRate: Kpi;
};

export type PlatformDayMetrics = MetricValues & { platform: Platform };

/** One day of the chart: the day total across networks plus each network's own values. */
export type DashboardSeriesDay = {
  date: IsoDate;
  total: MetricValues;
  platforms: PlatformDayMetrics[];
};

export type AccountSummaryWithRate = AccountSummary & { engagementRate: number | null };

export type DashboardData = {
  range: RangeDays;
  platforms: Platform[];
  current: DateRange;
  previous: DateRange;
  kpis: DashboardKpis;
  series: DashboardSeriesDay[];
  accounts: AccountSummaryWithRate[];
};

export type AccountDetailData = {
  range: RangeDays;
  current: DateRange;
  account: AccountSummaryWithRate;
  series: DailyMetrics[];
  topPosts: PostWithMetrics[];
};

export type PublishedPostsData = PostPage & {
  platforms: Platform[];
  accountId: string | null;
  sort: PostSort;
};
