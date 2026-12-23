'use client';

import { useState } from 'react';

import { latestValue, sumNullable } from '@/modules/metrics/components/account-detail-data';
import { trendOf } from '@/modules/metrics/components/chart-data';
import { formatCompact, formatDay, formatExact } from '@/modules/metrics/components/format';
import type { DailyMetrics } from '@/modules/metrics/repository';
import { ESTIMATED_IMPRESSIONS } from '@/modules/metrics/schemas';
import { es } from '@/shared/lib/i18n/es';
import { LineChart, type ChartDatum, type ChartSeries } from '@/shared/ui/chart/line-chart';
import type { Platform } from '@/shared/ui/platform-icon';

type MetricKey = 'followers' | 'impressions' | 'reach' | 'engagements';

type AccountDetailChartsProps = {
  series: DailyMetrics[];
  platform: Platform;
  period: string;
};

const copy = es.pages.accountDetail;

function shown(value: number | null): string {
  return value === null ? es.metrics.unavailable : formatExact(value);
}

function trend(values: (number | null)[]): string {
  return es.pages.dashboard.trend[trendOf(values)];
}

function rowsOf(series: DailyMetrics[], keys: MetricKey[]): ChartDatum[] {
  return series.map((day) => {
    const row: ChartDatum = { date: day.date };
    for (const key of keys) row[key] = day[key];
    return row;
  });
}

function AccountChart({
  title,
  summary,
  data,
  series,
  initialHighlight,
}: {
  title: string;
  summary: string;
  data: ChartDatum[];
  series: ChartSeries[];
  initialHighlight: string;
}) {
  const [highlighted, setHighlighted] = useState(initialHighlight);
  return (
    <section
      aria-label={title}
      className="flex min-w-0 flex-col gap-4 rounded-card border border-border bg-surface p-4"
    >
      <h2 className="text-lg leading-7 font-medium text-text">{title}</h2>
      <LineChart
        title={title}
        summary={summary}
        data={data}
        xKey="date"
        series={series}
        highlighted={highlighted}
        onHighlight={setHighlighted}
        formatX={formatDay}
        formatValue={formatCompact}
        formatExact={formatExact}
        emptyText={es.pages.dashboard.noData}
        legendLabel={es.chart.seriesLegend}
      />
    </section>
  );
}

/** Followers, impressions/reach and interactions of one account (Brief §12.4), on the shared chart. */
export function AccountDetailCharts({ series, platform, period }: AccountDetailChartsProps) {
  const color = `var(--platform-${platform})`;
  const values = (key: MetricKey) => series.map((day) => day[key]);
  const labelOf = (key: MetricKey) =>
    key === 'impressions' && ESTIMATED_IMPRESSIONS.includes(platform)
      ? es.metrics.estimatedImpressions
      : es.metrics[key].label;
  const metricSeries = (key: MetricKey): ChartSeries => ({
    key,
    label: labelOf(key),
    color,
  });

  return (
    <div className="flex flex-col gap-6">
      <AccountChart
        title={copy.followersChart}
        summary={copy.followersSummary(
          period,
          shown(latestValue(values('followers'))),
          trend(values('followers')),
        )}
        data={rowsOf(series, ['followers'])}
        series={[metricSeries('followers')]}
        initialHighlight="followers"
      />
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
        <AccountChart
          title={copy.reachChart}
          summary={copy.reachSummary(
            period,
            labelOf('impressions'),
            shown(sumNullable(values('impressions'))),
            shown(sumNullable(values('reach'))),
            trend(values('impressions')),
          )}
          data={rowsOf(series, ['impressions', 'reach'])}
          series={[metricSeries('impressions'), metricSeries('reach')]}
          initialHighlight="impressions"
        />
        <AccountChart
          title={copy.engagementsChart}
          summary={copy.engagementsSummary(
            period,
            shown(sumNullable(values('engagements'))),
            trend(values('engagements')),
          )}
          data={rowsOf(series, ['engagements'])}
          series={[metricSeries('engagements')]}
          initialHighlight="engagements"
        />
      </div>
    </div>
  );
}
