import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import {
  isIsolatedDay,
  LineChart,
  seriesToFade,
  type ChartDatum,
} from '@/shared/ui/chart/line-chart';

// Recharts draws nothing without a measured size, so the line and the area print the props they get.
vi.mock('recharts', () => {
  const Children = ({ children }: { children?: ReactNode }) => children;
  const Nothing = () => null;
  return {
    ResponsiveContainer: Children,
    ComposedChart: Children,
    CartesianGrid: Nothing,
    XAxis: Nothing,
    YAxis: Nothing,
    Tooltip: Nothing,
    Line: ({ stroke, strokeWidth, strokeDasharray }: Record<string, string>) => (
      <path data-line stroke={stroke} strokeWidth={strokeWidth} strokeDasharray={strokeDasharray} />
    ),
    Area: ({ fill, fillOpacity }: { fill: string; fillOpacity: number }) => (
      <path data-area fill={fill} fillOpacity={fillOpacity} />
    ),
  };
});

const series = [
  { key: 'instagram', label: 'Instagram', color: 'var(--platform-instagram)' },
  { key: 'x', label: 'X', color: 'var(--platform-x)' },
];

function render(data: ChartDatum[], shown = series) {
  return renderToStaticMarkup(
    <LineChart
      title="Impresiones por día"
      summary="Impresiones por día. Tendencia: sube."
      data={data}
      xKey="date"
      series={shown}
      highlighted="x"
      onHighlight={() => undefined}
      formatX={(value) => value}
      formatValue={(value) => String(value)}
      emptyText="No hay datos en este periodo."
    />,
  );
}

describe('LineChart', () => {
  const data = [
    { date: '2026-12-01', instagram: 10, x: 4 },
    { date: '2026-12-02', instagram: 12, x: null },
  ];

  it('exposes the text summary and the table alternative', () => {
    const html = render(data);
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Impresiones por día. Tendencia: sube."');
    expect(html).toContain('Ver como tabla');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('role="group" aria-label="Impresiones por día" tabindex="0"');
  });

  it('renders the legend as buttons with the highlighted network pressed', () => {
    const html = render(data);
    expect(html).toMatch(/aria-pressed="true"[^>]*>.*?X<\/button>/);
    expect(html).toMatch(/aria-pressed="false"[^>]*>.*?Instagram<\/button>/);
  });

  it('tints the area under the highlighted series with its color token', () => {
    expect(render(data)).toMatch(
      /<path data-area[^>]* fill="var\(--platform-x\)" fill-opacity="0.08"/,
    );
  });

  it('draws the other networks as thin solid lines in their own color', () => {
    const html = render(data);
    expect(html).toContain(
      '<path data-line="true" stroke="var(--platform-instagram)" stroke-width="1.5"></path>',
    );
    expect(html).not.toContain('linear-gradient');
  });

  it('dashes the line and the legend of a series with the color of the highlighted one', () => {
    const html = render(
      data,
      series.map((item) => ({ ...item, color: 'var(--platform-x)' })),
    );
    expect(html).toMatch(/<path data-line[^>]*stroke-dasharray=/);
    expect(html).toMatch(
      /aria-pressed="false"[^>]*><span[^>]*linear-gradient[^>]*><\/span>Instagram</,
    );
    expect(html).toMatch(/aria-pressed="true"[^>]*><span(?![^>]*linear-gradient)[^>]*><\/span>X</);
  });

  it('shows the empty text when no series has values', () => {
    const html = render([{ date: '2026-12-01', instagram: null, x: null }]);
    expect(html).toContain('No hay datos en este periodo.');
    expect(html).not.toContain('Ver como tabla');
  });
});

describe('seriesToFade', () => {
  const keys = ['instagram', 'x', 'youtube'];

  it('fades every series on a new metric and only the swapped pair on a new highlight', () => {
    const from = { title: 'Impresiones', highlighted: 'x' };
    expect(seriesToFade(from, { title: 'Alcance', highlighted: 'x' }, keys)).toEqual(keys);
    expect(seriesToFade(from, { title: 'Impresiones', highlighted: 'youtube' }, keys)).toEqual([
      'x',
      'youtube',
    ]);
  });
});

describe('isIsolatedDay', () => {
  const isolated = (values: (number | null)[]) => {
    const data = values.map((x, index) => ({ date: String(index), x }));
    return values.flatMap((_, index) => (isIsolatedDay(data, index, 'x') ? [index] : []));
  };

  it('finds the days without a neighbour with data, also at the edges', () => {
    expect(isolated([5, null, 0, null, 3, 4, null, 7])).toEqual([0, 2, 7]);
    expect(isolated([null, null, 7])).toEqual([2]);
    expect(isolated([7])).toEqual([0]);
  });

  it('finds none in a continuous or empty series', () => {
    expect(isolated([1, 2, 3])).toEqual([]);
    expect(isolated([null, null])).toEqual([]);
  });
});
