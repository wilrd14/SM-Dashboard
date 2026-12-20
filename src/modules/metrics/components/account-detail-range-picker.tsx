import Link from 'next/link';

import { accountDetailHref } from '@/modules/metrics/components/account-detail-data';
import type { RangeDays } from '@/modules/metrics/types';
import { es } from '@/shared/lib/i18n/es';
import { cn } from '@/shared/ui/cn';

const RANGES: RangeDays[] = [7, 30, 90];

/** 7 / 30 / 90 days as links to the same account, like the dashboard range selector. */
export function AccountDetailRangePicker({
  accountId,
  range,
}: {
  accountId: string;
  range: RangeDays;
}) {
  return (
    <nav
      aria-label={es.pages.dashboard.rangeLabel}
      className="inline-flex rounded-control border border-border bg-surface p-0.5"
    >
      {RANGES.map((option) => (
        <Link
          key={option}
          href={accountDetailHref(accountId, option)}
          aria-current={option === range ? 'true' : undefined}
          className={cn(
            'inline-flex min-h-10 items-center rounded-control px-3 text-xs leading-4 font-medium whitespace-nowrap text-text-muted hover:text-text md:min-h-7',
            option === range && 'bg-surface-2 text-text',
          )}
        >
          {es.pages.dashboard.rangeOption(option)}
        </Link>
      ))}
    </nav>
  );
}
