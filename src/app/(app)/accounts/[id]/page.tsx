import type { Metadata } from 'next';
import { Suspense } from 'react';
import { notFound } from 'next/navigation';

import { requireUser } from '@/modules/auth/session';
import { AccountDetailCharts } from '@/modules/metrics/components/account-detail-charts';
import { AccountDetailHeader } from '@/modules/metrics/components/account-detail-header';
import { AccountDetailRangePicker } from '@/modules/metrics/components/account-detail-range-picker';
import { AccountDetailTopPosts } from '@/modules/metrics/components/account-detail-top-posts';
import { formatPeriod } from '@/modules/metrics/components/format';
import { LoadError } from '@/modules/metrics/components/load-error';
import { getAccountDetail } from '@/modules/metrics/service';
import { es } from '@/shared/lib/i18n/es';

import { AccountDetailSkeleton } from './loading';

// Without the name of the account, the title cannot reveal one that belongs to somebody else.
export const metadata: Metadata = { title: es.pages.accountDetail.title };

type AccountDetailPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function AccountDetail({ params, searchParams }: AccountDetailPageProps) {
  const session = await requireUser();
  if (!session.ok) notFound();

  const [{ id }, query] = await Promise.all([params, searchParams]);
  const detail = await getAccountDetail(session.data.user.id, id, query);

  if (!detail.ok) {
    if (detail.error.code === 'NOT_FOUND') notFound();
    return (
      <section className="flex flex-col gap-6">
        <h1 className="text-2xl leading-8 font-medium text-text">{es.pages.accountDetail.title}</h1>
        <LoadError />
      </section>
    );
  }

  const { account, range, current, series, topPosts } = detail.data;
  const period = formatPeriod(current);
  const timeZone = session.data.user.timezone;

  return (
    <section className="flex flex-col gap-6">
      <AccountDetailHeader account={account} now={new Date()} timeZone={timeZone} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-mono text-xs leading-4 text-text-muted">
          <span className="font-sans font-medium text-text">
            {es.pages.dashboard.rangeTitle(range)}
          </span>
          {' · '}
          {period}
        </p>
        <AccountDetailRangePicker accountId={account.accountId} range={range} />
      </div>
      <AccountDetailCharts series={series} platform={account.platform} period={period} />
      <AccountDetailTopPosts posts={topPosts} platform={account.platform} timeZone={timeZone} />
    </section>
  );
}

export default function AccountDetailPage(props: AccountDetailPageProps) {
  return (
    <Suspense fallback={<AccountDetailSkeleton />}>
      <AccountDetail {...props} />
    </Suspense>
  );
}
