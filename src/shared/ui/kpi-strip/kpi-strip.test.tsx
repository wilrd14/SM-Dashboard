import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { KpiStrip, KpiStripSkeleton, type KpiCell } from '@/shared/ui/kpi-strip/kpi-strip';
import { TooltipProvider } from '@/shared/ui/tooltip';

const cells: KpiCell[] = [
  {
    id: 'impressions',
    label: 'Impresiones',
    definition: 'Veces que se mostró',
    value: '12,4 k',
    exactValue: '12.400',
    change: { direction: 'up', text: '+12,3 %' },
    selectable: true,
  },
  {
    id: 'reach',
    label: 'Alcance',
    definition: 'Personas distintas',
    value: '8 k',
    change: { direction: 'down', text: '-5 %' },
    selectable: true,
  },
  {
    id: 'rate',
    label: 'Tasa de interacción',
    definition: 'Interacciones entre alcance',
    value: null,
    change: null,
    selectable: false,
  },
];

function render(selected = 'impressions') {
  return renderToStaticMarkup(
    <TooltipProvider>
      <KpiStrip
        cells={cells}
        selected={selected}
        onSelect={() => undefined}
        comparison="vs los 30 días anteriores"
      />
    </TooltipProvider>,
  );
}

describe('KpiStrip', () => {
  it('marks only the selected metric as pressed', () => {
    const html = render('reach');
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(1);
    expect(html).toMatch(
      /aria-pressed="true"[^>]*data-kpi="reach"|data-kpi="reach"[^>]*aria-pressed="true"/,
    );
  });

  it('shows variation with an arrow, a word and the comparison, never only color', () => {
    const html = render();
    expect(html).toContain('▲');
    expect(html).toContain('▼');
    expect(html).toContain('Sube');
    expect(html).toContain('Baja');
    expect(html).toContain('+12,3 %');
    expect(html).toContain('vs los 30 días anteriores');
  });

  it('shows "No disponible" for a missing value and the rate cell is not a button', () => {
    const html = render();
    expect(html).toContain('No disponible');
    expect(html).not.toMatch(/data-kpi="rate"[^>]*aria-pressed/);
  });

  it('keeps the exact value available', () => {
    expect(render()).toContain('title="12.400"');
  });

  it('renders skeletons while loading', () => {
    const html = renderToStaticMarkup(<KpiStripSkeleton />);
    expect(html.match(/aria-busy="true"/g)?.length).toBeGreaterThan(0);
  });
});
