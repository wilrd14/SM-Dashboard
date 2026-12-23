import { Info } from 'lucide-react';

import { es } from '@/shared/lib/i18n/es';
import { cn } from '@/shared/ui/cn';
import { Skeleton } from '@/shared/ui/skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';

export type KpiCell = {
  id: string;
  label: string;
  definition: string;
  /** Formatted value; null renders "No disponible". */
  value: string | null;
  exactValue?: string;
  change: { direction: 'up' | 'down' | 'flat'; text: string } | null;
  /** Cells with a daily series are buttons that pick the chart metric. */
  selectable: boolean;
};

type KpiStripProps = {
  cells: KpiCell[];
  selected: string;
  onSelect: (id: string) => void;
  /** "vs los 30 días anteriores" */
  comparison: string;
};

// 2 / 3 / 5 per row at mobile / tablet / desktop; `grow` makes the last row fill the width.
const CELL =
  'relative flex min-w-0 grow basis-2/5 flex-col gap-1 bg-surface p-4 md:basis-1/4 lg:basis-0 lg:px-3';
const STRIP = 'flex flex-wrap gap-px overflow-hidden rounded-card border border-border bg-border';

const CHANGE = {
  up: { arrow: '▲', word: es.metrics.up, color: 'text-success' },
  down: { arrow: '▼', word: es.metrics.down, color: 'text-danger' },
  flat: { arrow: '=', word: es.metrics.flat, color: 'text-text-muted' },
};

function CellBody({ cell, comparison }: { cell: KpiCell; comparison: string }) {
  const change = cell.change ? CHANGE[cell.change.direction] : null;
  return (
    <>
      <span className="sr-only">{cell.label}: </span>
      {cell.value === null ? (
        <span className="block py-2 text-sm leading-5 text-text-muted">
          {es.metrics.unavailable}
        </span>
      ) : (
        // 28 px KPI value is fixed by Brief §5.2 and has no Tailwind step.
        <span
          title={cell.exactValue}
          className="block font-mono text-[28px] leading-9 font-medium whitespace-nowrap text-text tabular-nums"
        >
          {cell.value}
        </span>
      )}
      {change && cell.change ? (
        <span className="block text-xs leading-4">
          <span className={change.color}>
            <span aria-hidden>{change.arrow} </span>
            <span className="sr-only">{change.word} </span>
            <span className="font-mono tabular-nums">{cell.change.text}</span>
          </span>{' '}
          <span className="text-text-muted">{comparison}</span>
        </span>
      ) : null}
    </>
  );
}

export function KpiStrip({ cells, selected, onSelect, comparison }: KpiStripProps) {
  return (
    <div className={cn(STRIP, 'animate-rise-in')}>
      {cells.map((cell) => {
        const isSelected = cell.selectable && cell.id === selected;
        return (
          <div key={cell.id} className={cn(CELL, isSelected && 'bg-surface-2')}>
            <div className="flex items-center gap-1">
              <span aria-hidden className="text-xs leading-4 font-medium text-text-muted">
                {cell.label}
              </span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label={es.metrics.whatIs(cell.label)}
                    className="touch-area z-10 -m-1 inline-flex size-6 shrink-0 items-center justify-center rounded-control text-text-muted hover:text-text"
                  >
                    <Info aria-hidden className="size-3.5" strokeWidth={1.5} />
                  </button>
                </TooltipTrigger>
                <TooltipContent className="max-w-64">{cell.definition}</TooltipContent>
              </Tooltip>
            </div>
            {cell.selectable ? (
              <button
                type="button"
                data-kpi={cell.id}
                aria-pressed={isSelected}
                onClick={() => onSelect(cell.id)}
                className="group w-full rounded-control text-left after:absolute after:inset-0 after:content-['']"
              >
                {/* Scaling the button itself would shrink its `after:` hit area mid-press. */}
                <span className="block transition-[scale] motion-safe:group-active:scale-97">
                  <CellBody cell={cell} comparison={comparison} />
                </span>
              </button>
            ) : (
              <div data-kpi={cell.id}>
                <CellBody cell={cell} comparison={comparison} />
              </div>
            )}
            {isSelected ? (
              <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 bg-primary" />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function KpiStripSkeleton({ count = 5 }: { count?: number }) {
  return (
    <div className={STRIP} aria-busy="true">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className={CELL}>
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-9 w-24" />
          <Skeleton className="h-4 w-32" />
        </div>
      ))}
    </div>
  );
}
