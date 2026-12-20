import type { ReactNode } from 'react';

import { listAccounts } from '@/modules/accounts/service';
import { getSession } from '@/modules/auth/session';
import { es } from '@/shared/lib/i18n/es';
import { AppShell } from '@/shared/ui/app-shell/app-shell';
import { SyncStatus } from '@/shared/ui/sync-status/sync-status';
import { Toaster } from '@/shared/ui/toast';
import { TooltipProvider } from '@/shared/ui/tooltip';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  const accounts = session ? await listAccounts(session.user.id) : [];
  const syncAccounts = accounts.map((account) => ({
    label: `${es.platforms[account.platform]} · ${account.handle}`,
    status: account.status,
    lastSyncedAt: account.lastSyncedAt,
  }));

  return (
    <TooltipProvider>
      <AppShell syncStatus={<SyncStatus accounts={syncAccounts} now={new Date()} />}>
        {children}
      </AppShell>
      <Toaster />
    </TooltipProvider>
  );
}
