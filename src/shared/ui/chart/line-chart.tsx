'use client';

import { useId, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type DotItemDotProps,
} from 'recharts';

import { es } from '@/shared/lib/i18n/es';
import { Button } from '@/shared/ui/button';
import { cn } from '@/shared/ui/cn';
import { TableScroll } from '@/shared/ui/table-scroll';

export type ChartSeries = {
  key: string;
  label: string;
  /** A CSS color, normally a token: `var(--platform-instagram)`. */
  color: string;
};

export type ChartDatum = Record<string, string | number | null | undefined>;

type LineChartProps = {
  title: string;
  /** Text summary with the trend, read instead of the drawing (Brief §9). */
  summary: string;
  data: ChartDatum[];
  xKey: string;
  series: ChartSeries[];
  highlighted: string | null;
  onHighlight: (key: string) => void;
  formatX: (value: string) => string;
  /** Compact format for axis and tooltip. */
  formatValue: (value: number) => string;
  /** Exact format for the accessible table; defaults to `formatValue`. */
  formatExact?: (value: number) => string;
  emptyText: string;
  /** Accessible name of the legend buttons; defaults to the network legend of the dashboard. */
  legendLabel?: string;
};

const TICK = { fill: 'var(--color-text-muted)', fontSize: 12 };

function hasValues(data: ChartDatum[], series: ChartSeries[]) {
  return data.some((row) => series.some((item) => typeof row[item.key] === 'number'));
}

/** A day with data and no neighbour with data: a line needs two points, so it would not be drawn. */
export function isIsolatedDay(data: ChartDatum[], index: number, key: string): boolean {
  const reported = (at: number) => typeof data[at]?.[key] === 'number';
  return reported(index) && !reported(index - 1) && !reported(index + 1);
}

/** Two metrics of one network share its color: the one that is not highlighted is dashed. */
function isDashed(item: ChartSeries, series: ChartSeries[], highlighted: string | null): boolean {
  return (
    item.key !== highlighted &&
    series.some((other) => other.key === highlighted && other.color === item.color)
  );
}

function swatch(item: ChartSeries, series: ChartSeries[], highlighted: string | null): string {
  const { color } = item;
  return isDashed(item, series, highlighted)
    ? `linear-gradient(90deg, ${color} 3px, transparent 3px 5px, ${color} 5px)`
    : color;
}

/** Daily line chart: every series in its color, the highlighted one thicker and with an area. */
export function LineChart(props: LineChartProps) {
  const { summary, data, series, highlighted, onHighlight, emptyText } = props;
  const [showTable, setShowTable] = useState(false);
  const tableId = useId();

  if (!hasValues(data, series)) {
    return (
      <div className="flex h-70 items-center justify-center rounded-control bg-surface-2 px-4 text-center text-sm leading-5 text-text-muted">
        {emptyText}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div role="img" aria-label={summary} className="h-70 w-full">
        <ChartDrawing {...props} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label={props.legendLabel ?? es.chart.legend}
          className="flex flex-wrap gap-1"
        >
          {series.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-pressed={item.key === highlighted}
              onClick={() => onHighlight(item.key)}
              className={cn(
                'inline-flex min-h-11 items-center gap-2 rounded-control px-2 text-xs leading-4 font-medium text-text-muted transition-[scale] motion-safe:active:scale-97 hover:bg-surface-2 hover:text-text md:min-h-8',
                item.key === highlighted && 'bg-surface-2 text-text',
              )}
            >
              <span
                aria-hidden
                className="size-2 shrink-0 rounded-xs"
                style={{ background: swatch(item, series, highlighted) }}
              />
              {item.label}
            </button>
          ))}
        </div>
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={showTable}
          aria-controls={tableId}
          onClick={() => setShowTable((value) => !value)}
        >
          {showTable ? es.chart.hideTable : es.chart.showTable}
        </Button>
      </div>
      <TableScroll id={tableId} hidden={!showTable} label={props.title}>
        {showTable ? <ChartTable {...props} /> : null}
      </TableScroll>
    </div>
  );
}

type Drawn = Pick<LineChartProps, 'title' | 'highlighted'>;

/** Keys of the series to fade in: all of them on a new metric, only the swapped pair on a new highlight. */
export function seriesToFade(from: Drawn, to: Drawn, keys: string[]): string[] {
  if (from.title !== to.title) return keys;
  return keys.filter((key) => key === from.highlighted || key === to.highlighted);
}

function ChartDrawing(props: LineChartProps) {
  const { title, data, xKey, series, highlighted, formatX, formatValue } = props;
  const [drawn, setDrawn] = useState({ title, highlighted, fading: [] as string[] });
  if (drawn.title !== title || drawn.highlighted !== highlighted) {
    const keys = series.map((item) => item.key);
    setDrawn({ title, highlighted, fading: seriesToFade(drawn, props, keys) });
  }
  // The title in `key` remounts the lines on a new metric, which restarts the animation.
  const fadeClass = (key: string) => (drawn.fading.includes(key) ? 'animate-fade-in' : undefined);
  const isolatedDot = (key: string, color: string) =>
    function IsolatedDot({ index, cx, cy }: DotItemDotProps) {
      return isIsolatedDay(data, index, key) ? (
        <circle className={fadeClass(key)} cx={cx} cy={cy} r={3} fill={color} />
      ) : null;
    };
  const others = series.filter((item) => item.key !== highlighted);
  const main = series.find((item) => item.key === highlighted);
  return (
    // Dropping the class once it ends keeps the fade from replaying if the chart is redrawn later.
    <div className="size-full" onAnimationEnd={() => setDrawn({ ...drawn, fading: [] })}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--color-border)" />
          <XAxis
            dataKey={xKey}
            tickFormatter={formatX}
            tick={TICK}
            axisLine={false}
            tickLine={false}
            minTickGap={24}
          />
          <YAxis
            tickFormatter={formatValue}
            tick={TICK}
            axisLine={false}
            tickLine={false}
            width={48}
          />
          <Tooltip
            cursor={{ stroke: 'var(--color-border)' }}
            content={({ active, payload, label }) =>
              active && payload.length > 0 ? (
                <div className="rounded-control border border-border bg-surface px-2 py-1 text-xs leading-4 text-text shadow-float">
                  <p className="text-text-muted">{formatX(String(label))}</p>
                  {payload.map((entry) => (
                    <p key={String(entry.dataKey)} className="flex justify-between gap-3">
                      <span>{series.find((item) => item.key === entry.dataKey)?.label}</span>
                      <span className="font-mono tabular-nums">
                        {typeof entry.value === 'number' ? formatValue(entry.value) : '—'}
                      </span>
                    </p>
                  ))}
                </div>
              ) : null
            }
          />
          {others.map((item) => (
            <Line
              key={`${title}-${item.key}`}
              className={fadeClass(item.key)}
              type="monotone"
              dataKey={item.key}
              stroke={item.color}
              strokeWidth={1.5}
              strokeDasharray={isDashed(item, series, highlighted) ? '4 4' : undefined}
              dot={isolatedDot(item.key, item.color)}
              isAnimationActive={false}
            />
          ))}
          {main ? (
            <Area
              key={`${title}-${main.key}`}
              className={fadeClass(main.key)}
              type="monotone"
              dataKey={main.key}
              stroke={main.color}
              strokeWidth={2.5}
              fill={main.color}
              fillOpacity={0.08}
              dot={isolatedDot(main.key, main.color)}
              isAnimationActive={false}
            />
          ) : null}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function ChartTable(props: LineChartProps) {
  const { title, data, xKey, series, formatX } = props;
  const format = props.formatExact ?? props.formatValue;
  return (
    <table className="w-full text-left text-sm leading-5">
      <caption className="sr-only">{title}</caption>
      <thead>
        <tr className="border-b border-border text-xs leading-4 font-medium text-text-muted">
          <th scope="col" className="py-2 pr-4 font-medium">
            {es.chart.date}
          </th>
          {series.map((item) => (
            <th key={item.key} scope="col" className="py-2 pr-4 text-right font-medium">
              {item.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {data.map((row) => (
          <tr key={String(row[xKey])} className="border-b border-border last:border-0">
            <th scope="row" className="py-2 pr-4 font-normal whitespace-nowrap">
              {formatX(String(row[xKey]))}
            </th>
            {series.map((item) => {
              const value = row[item.key];
              return (
                <td key={item.key} className="py-2 pr-4 text-right font-mono tabular-nums">
                  {typeof value === 'number' ? format(value) : es.metrics.unavailable}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
