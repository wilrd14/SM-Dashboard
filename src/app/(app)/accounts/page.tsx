import type { Metadata } from 'next';
import { Suspense } from 'react';

import { AccountsList } from '@/modules/accounts/components/accounts-list';
import { AccountsToast } from '@/modules/accounts/components/accounts-toast';
import { ConnectAccountDialog } from '@/modules/accounts/components/connect-account-dialog';
import { buildPlatformOptions } from '@/modules/accounts/components/format';
import { listAccounts } from '@/modules/accounts/service';
import { requireUser } from '@/modules/auth/session';
import { listProviders } from '@/modules/providers/registry';
import { es } from '@/shared/lib/i18n/es';

import AccountsLoading from './loading';

export const metadata: Metadata = { title: es.pages.accounts.title };

type AccountsPageProps = {
  searchParams: Promise<{ connected?: string; error?: string }>;
};

async function AccountsContent({ searchParams }: AccountsPageProps) {
  const session = await requireUser();
  if (!session.ok) {
    return null;
  }
  const params = await searchParams;
  const [accounts, providers] = await Promise.all([
    listAccounts(session.data.user.id),
    Promise.resolve(listProviders()),
  ]);
  const platforms = buildPlatformOptions(
    providers.map((provider) => ({
      platform: provider.platform,
      configured: provider.isConfigured(),
    })),
  );
  const nowIso = new Date().toISOString();

  return (
    <section className="flex flex-col gap-6">
      <AccountsToast connected={params.connected} error={params.error} />
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-medium leading-8 text-text">{es.pages.accounts.title}</h1>
          <p className="mt-1 text-sm leading-5 text-text-muted">{es.accounts.subtitle}</p>
        </div>
        {accounts.length > 0 ? <ConnectAccountDialog platforms={platforms} /> : null}
      </header>
      <AccountsList
        accounts={accounts}
        platforms={platforms}
        timeZone={session.data.user.timezone}
        nowIso={nowIso}
      />
    </section>
  );
}

export default function AccountsPage({ searchParams }: AccountsPageProps) {
  return (
    <Suspense fallback={<AccountsLoading />}>
      <AccountsContent searchParams={searchParams} />
    </Suspense>
  );
}
