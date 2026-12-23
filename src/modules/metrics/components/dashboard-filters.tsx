'use client';

import { Download } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useOptimistic, useTransition } from 'react';

import {
  dashboardHref,
  exportHref,
  type DashboardSelection,
} from '@/modules/metrics/components/dashboard-url';
import { PlatformFilter } from '@/modules/metrics/components/platform-filter';
import { RangePicker } from '@/modules/metrics/components/range-picker';
import { es } from '@/shared/lib/i18n/es';
import { Button } from '@/shared/ui/button';
import type { Platform } from '@/shared/ui/platform-icon';

type DashboardFiltersProps = DashboardSelection & {
  /** Networks the user has accounts on. */
  options: Platform[];
  /** Last day of the range. */
  to: string;
};

/** Range, networks and CSV export; every change rewrites the URL. */
export function DashboardFilters({ range, platforms, options, to }: DashboardFiltersProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // Ahead of the URL while it changes, so each change adds to the previous one instead of undoing it.
  const [chosen, setChosen] = useOptimistic<DashboardSelection>({ range, platforms });

  const change = (changes: Partial<DashboardSelection>) =>
    startTransition(() => {
      const next = { ...chosen, ...changes };
      setChosen(next);
      router.push(dashboardHref(next));
    });

  return (
    <div className="flex flex-wrap items-center gap-2">
      <RangePicker {...chosen} onChange={(next) => change({ range: next })} />
      <PlatformFilter
        selected={chosen.platforms}
        options={options}
        pending={pending}
        onChange={(next) => change({ platforms: next })}
      />
      <Button asChild variant="secondary" size="sm" className="min-h-11 md:min-h-8">
        <a href={exportHref(chosen, to)}>
          <Download aria-hidden className="size-4" strokeWidth={1.5} />
          {es.pages.dashboard.exportCsv}
        </a>
      </Button>
    </div>
  );
}
