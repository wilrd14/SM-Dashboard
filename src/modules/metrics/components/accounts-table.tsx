import Link from 'next/link';

import { formatExact, formatPercent } from '@/modules/metrics/components/format';
import type { AccountSummaryWithRate } from '@/modules/metrics/types';
import { es } from '@/shared/lib/i18n/es';
import { TableScroll } from '@/shared/ui/table-scroll';

const PLATFORM_SWATCH = {
  instagram: 'bg-platform-instagram',
  facebook: 'bg-platform-facebook',
  x: 'bg-platform-x',
  linkedin: 'bg-platform-linkedin',
  tiktok: 'bg-platform-tiktok',
  youtube: 'bg-platform-youtube',
  mock: 'bg-platform-mock',
} as const;

const columns = es.pages.dashboard.columns;
const HEAD = 'px-4 py-2 text-xs leading-4 font-medium text-text-muted';

function Value({ value }: { value: string | null }) {
  return value === null ? (
    <span className="text-text-muted">{es.metrics.unavailable}</span>
  ) : (
    <span className="font-mono tabular-nums">{value}</span>
  );
}

// shortcut: no per-account follower change column; getDashboard does not return the previous
// value per account. Add it when the service exposes it.
/** "Por cuenta" table (Brief §12.2); each account links to its detail page. */
export function AccountsTable({ accounts }: { accounts: AccountSummaryWithRate[] }) {
  return (
    <section
      aria-labelledby="dashboard-accounts-title"
      className="flex flex-col gap-2 rounded-card border border-border bg-surface py-4"
    >
      <h2 id="dashboard-accounts-title" className="px-4 text-lg leading-7 font-medium text-text">
        {es.pages.dashboard.byAccount}
      </h2>
      <TableScroll label={es.pages.dashboard.byAccount}>
        <table className="w-full min-w-xl text-left text-sm leading-5">
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className={HEAD}>
                {columns.account}
              </th>
              <th scope="col" className={HEAD}>
                {columns.platform}
              </th>
              <th scope="col" className={`${HEAD} text-right`}>
                {columns.followers}
              </th>
              <th scope="col" className={`${HEAD} text-right`}>
                {columns.engagements}
              </th>
              <th scope="col" className={`${HEAD} text-right`}>
                {columns.rate}
              </th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((account) => (
              <tr
                key={account.accountId}
                className="border-b border-border last:border-0 hover:bg-surface-2"
              >
                <th scope="row" className="px-4 py-2 font-normal">
                  <Link
                    href={`/accounts/${account.accountId}`}
                    className="flex min-h-11 flex-col justify-center rounded-control text-text hover:underline md:min-h-0"
                  >
                    <span className="font-medium">{account.displayName}</span>
                    <span className="text-xs leading-4 text-text-muted">{account.handle}</span>
                  </Link>
                </th>
                <td className="px-4 py-2 whitespace-nowrap">
                  <span className="inline-flex items-center gap-2">
                    <span
                      aria-hidden
                      className={`size-2 rounded-xs ${PLATFORM_SWATCH[account.platform]}`}
                    />
                    {es.platforms[account.platform]}
                  </span>
                </td>
                <td className="px-4 py-2 text-right">
                  <Value
                    value={account.followers === null ? null : formatExact(account.followers)}
                  />
                </td>
                <td className="px-4 py-2 text-right">
                  <Value
                    value={account.engagements === null ? null : formatExact(account.engagements)}
                  />
                </td>
                <td className="px-4 py-2 text-right">
                  <Value
                    value={
                      account.engagementRate === null ? null : formatPercent(account.engagementRate)
                    }
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </section>
  );
}
