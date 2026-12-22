'use client';

import { useState } from 'react';

import {
  chartPlatforms,
  CHART_METRICS,
  defaultHighlight,
  toChartRows,
  trendOf,
  type ChartMetric,
} from '@/modules/metrics/components/chart-data';
import {
  formatChange,
  formatCompact,
  formatDay,
  formatExact,
  formatPercent,
} from '@/modules/metrics/components/format';
import type { DashboardData } from '@/modules/metrics/types';
import { es } from '@/shared/lib/i18n/es';
import { LineChart } from '@/shared/ui/chart/line-chart';
import { KpiStrip, type KpiCell } from '@/shared/ui/kpi-strip/kpi-strip';

type DashboardOverviewProps = Pick<DashboardData, 'kpis' | 'series' | 'accounts' | 'range'> & {
  period: string;
};

const DEFAULT_METRIC: ChartMetric = 'impressions';

function buildCells(kpis: DashboardData['kpis']): KpiCell[] {
  const countCells: KpiCell[] = CHART_METRICS.map((metric) => {
    const { value, change } = kpis[metric];
    return {
      id: metric,
      label: es.metrics[metric].label,
      definition: es.metrics[metric].definition,
      value: value === null ? null : formatCompact(value),
      exactValue: value === null ? undefined : formatExact(value),
      change: formatChange(change),
      selectable: true,
    };
  });
  const rate = kpis.engagementRate;
  return [
    ...countCells,
    {
      id: 'engagementRate',
      label: es.metrics.engagementRate.label,
      definition: es.metrics.engagementRate.definition,
      value: rate.value === null ? null : formatPercent(rate.value),
      change: formatChange(rate.change),
      selectable: false,
    },
  ];
}

/** KPI strip and chart; the strip picks the chart metric and the legend the highlighted network. */
export function DashboardOverview({
  kpis,
  series,
  accounts,
  range,
  period,
}: DashboardOverviewProps) {
  const [metric, setMetric] = useState<ChartMetric>(DEFAULT_METRIC);
  const platforms = chartPlatforms(series, metric);
  const [highlighted, setHighlighted] = useState(() => defaultHighlight(accounts, platforms));
  // A network filter can drop the highlighted network; fall back to the default one.
  const activeHighlight =
    highlighted && platforms.includes(highlighted)
      ? highlighted
      : defaultHighlight(accounts, platforms);

  const label = es.metrics[metric].label;
  const total = kpis[metric].value;
  const summary = es.pages.dashboard.chartSummary(
    label,
    period,
    total === null ? es.metrics.unavailable : formatExact(total),
    es.pages.dashboard.trend[trendOf(series.map((day) => day.total[metric]))],
  );

  return (
    <div className="flex flex-col gap-6">
      <KpiStrip
        cells={buildCells(kpis)}
        selected={metric}
        onSelect={(id) => {
          const next = CHART_METRICS.find((item) => item === id);
          if (next) setMetric(next);
        }}
        comparison={es.pages.dashboard.comparison(range)}
      />
      <section
        aria-labelledby="dashboard-chart-title"
        className="flex flex-col gap-4 rounded-card border border-border bg-surface p-4"
      >
        <h2 id="dashboard-chart-title" className="text-lg leading-7 font-medium text-text">
          {es.pages.dashboard.chartTitle(label)}
        </h2>
        <LineChart
          title={es.pages.dashboard.chartTitle(label)}
          summary={summary}
          data={toChartRows(series, metric, platforms)}
          xKey="date"
          series={platforms.map((platform) => ({
            key: platform,
            label: es.platforms[platform],
            color: `var(--platform-${platform})`,
          }))}
          highlighted={activeHighlight}
          onHighlight={(key) => setHighlighted(platforms.find((item) => item === key) ?? null)}
          formatX={formatDay}
          formatValue={formatCompact}
          formatExact={formatExact}
          emptyText={es.pages.dashboard.noData}
        />
      </section>
    </div>
  );
}
