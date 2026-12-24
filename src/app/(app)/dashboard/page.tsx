import type { Metadata } from 'next';
import { Plug } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { listAccounts } from '@/modules/accounts/service';
import { requireUser } from '@/modules/auth/session';
import { AccountsTable } from '@/modules/metrics/components/accounts-table';
import { DashboardFilters } from '@/modules/metrics/components/dashboard-filters';
import { DashboardOverview } from '@/modules/metrics/components/dashboard-overview';
import { formatPeriod } from '@/modules/metrics/components/format';
import { LoadError } from '@/modules/metrics/components/load-error';
import { ReauthBanners } from '@/modules/metrics/components/reauth-banners';
import { PLATFORMS } from '@/modules/metrics/schemas';
import { getDashboard } from '@/modules/metrics/service';
import { es } from '@/shared/lib/i18n/es';
import { buttonVariants } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';

export const metadata: Metadata = { title: es.pages.dashboard.title };

type DashboardPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  const session = await requireUser();
  if (!session.ok) notFound();
  const userId = session.data.user.id;

  const [accounts, dashboard] = await Promise.all([
    listAccounts(userId),
    getDashboard(userId, await searchParams),
  ]);

  if (accounts.length === 0) {
    return (
      <section className="flex flex-col gap-6">
        <h1 className="text-2xl leading-8 font-medium text-text">{es.pages.dashboard.title}</h1>
        <EmptyState
          icon={Plug}
          title={es.pages.dashboard.empty.title}
          description={es.pages.dashboard.empty.description}
          action={
            <Link href="/accounts" className={buttonVariants({ variant: 'primary' })}>
              {es.pages.dashboard.empty.action}
            </Link>
          }
        />
      </section>
    );
  }

  if (!dashboard.ok) {
    return (
      <section className="flex flex-col gap-6">
        <h1 className="text-2xl leading-8 font-medium text-text">{es.pages.dashboard.title}</h1>
        <LoadError />
      </section>
    );
  }

  const { range, platforms, current, kpis, series } = dashboard.data;
  const period = formatPeriod(current);
  const owned = new Set(accounts.map((account) => account.platform));

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl leading-8 font-medium text-text">
            {es.pages.dashboard.rangeTitle(range)}
          </h1>
          <p className="font-mono text-xs leading-4 text-text-muted">{period}</p>
        </div>
        <DashboardFilters
          range={range}
          platforms={platforms}
          options={PLATFORMS.filter((platform) => owned.has(platform))}
          to={current.to}
        />
      </header>
      <ReauthBanners accounts={accounts.filter((account) => account.status === 'needs_reauth')} />
      <DashboardOverview
        kpis={kpis}
        series={series}
        accounts={dashboard.data.accounts}
        range={range}
        period={period}
      />
      <AccountsTable accounts={dashboard.data.accounts} />
    </section>
  );
}
