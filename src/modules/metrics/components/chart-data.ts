import { ESTIMATED_IMPRESSIONS, PLATFORMS } from '@/modules/metrics/schemas';
import type { DashboardSeriesDay } from '@/modules/metrics/types';
import { es } from '@/shared/lib/i18n/es';
import type { Platform } from '@/shared/ui/platform-icon';

type MetricValues = DashboardSeriesDay['total'];

/** The four KPIs with a daily series; they pick the chart metric. */
export const CHART_METRICS = ['followers', 'impressions', 'reach', 'engagements'] as const;
export type ChartMetric = (typeof CHART_METRICS)[number];

/** Name of a network in the chart, which says when its figures for the metric are estimated. */
export function networkLabel(platform: Platform, metric: ChartMetric): string {
  const name = es.platforms[platform];
  return metric === 'impressions' && ESTIMATED_IMPRESSIONS.includes(platform)
    ? es.metrics.estimated(name)
    : name;
}

export type ChartRow = { date: string } & Partial<Record<Platform, number | null>>;

/** One row per day with the chosen metric of every charted network (null when not reported). */
export function toChartRows(
  series: DashboardSeriesDay[],
  metric: keyof MetricValues,
  platforms: Platform[],
): ChartRow[] {
  return series.map((day) => {
    const row: ChartRow = { date: day.date };
    for (const platform of platforms) {
      row[platform] = day.platforms.find((item) => item.platform === platform)?.[metric] ?? null;
    }
    return row;
  });
}

/** Networks with data in the chosen metric, in the canonical order. */
export function chartPlatforms(series: DashboardSeriesDay[], metric: ChartMetric): Platform[] {
  const reported = series.flatMap((day) => day.platforms.filter((item) => item[metric] !== null));
  const present = new Set(reported.map((item) => item.platform));
  return PLATFORMS.filter((platform) => present.has(platform));
}

export function hasChartData(rows: ChartRow[], platforms: Platform[]): boolean {
  return rows.some((row) => platforms.some((platform) => row[platform] != null));
}

/** Network highlighted by default: the one with the most followers among the charted ones. */
export function defaultHighlight(
  accounts: { platform: Platform; followers: number | null }[],
  platforms: Platform[],
): Platform | null {
  const totals = new Map<Platform, number>();
  for (const { platform, followers } of accounts) {
    if (followers !== null && platforms.includes(platform)) {
      totals.set(platform, (totals.get(platform) ?? 0) + followers);
    }
  }
  let best: Platform | null = platforms[0] ?? null;
  let bestTotal = -1;
  for (const [platform, total] of totals) {
    if (total > bestTotal) [best, bestTotal] = [platform, total];
  }
  return best;
}

/** The network the user chose while it is charted; otherwise the default one. */
export function activeHighlight(
  chosen: Platform | null,
  accounts: { platform: Platform; followers: number | null }[],
  platforms: Platform[],
): Platform | null {
  return chosen && platforms.includes(chosen) ? chosen : defaultHighlight(accounts, platforms);
}

const FLAT_THRESHOLD = 0.05;

/** Trend for the chart's text summary: second half of the range against the first (±5 % = flat). */
export function trendOf(values: (number | null)[]): 'up' | 'down' | 'flat' {
  const half = Math.floor(values.length / 2);
  const sum = (items: (number | null)[]) =>
    items.reduce<number>((acc, item) => acc + (item ?? 0), 0);
  const first = sum(values.slice(0, half));
  const second = sum(values.slice(values.length - half));
  if (first === 0) return second > 0 ? 'up' : 'flat';
  const change = (second - first) / first;
  if (change > FLAT_THRESHOLD) return 'up';
  if (change < -FLAT_THRESHOLD) return 'down';
  return 'flat';
}
