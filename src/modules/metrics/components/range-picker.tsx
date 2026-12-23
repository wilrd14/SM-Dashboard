import Link from 'next/link';

import { dashboardHref } from '@/modules/metrics/components/dashboard-url';
import type { RangeDays } from '@/modules/metrics/types';
import { es } from '@/shared/lib/i18n/es';
import { cn } from '@/shared/ui/cn';
import type { Platform } from '@/shared/ui/platform-icon';

const RANGES: RangeDays[] = [7, 30, 90];

/** 7 / 30 / 90 days as links, so the range lives in the URL. */
export function RangePicker({ range, platforms }: { range: RangeDays; platforms: Platform[] }) {
  return (
    <nav
      aria-label={es.pages.dashboard.rangeLabel}
      className="inline-flex rounded-control border border-border bg-surface p-0.5"
    >
      {RANGES.map((option) => (
        <Link
          key={option}
          href={dashboardHref({ range: option, platforms })}
          aria-current={option === range ? 'true' : undefined}
          className={cn(
            'touch-area inline-flex min-h-10 items-center rounded-control px-3 text-xs leading-4 font-medium whitespace-nowrap text-text-muted hover:text-text md:min-h-7',
            option === range && 'bg-surface-2 text-text',
          )}
        >
          {es.pages.dashboard.rangeOption(option)}
        </Link>
      ))}
    </nav>
  );
}
