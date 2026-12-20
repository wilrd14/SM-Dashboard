import { Suspense, type ReactNode } from 'react';

import { listAccounts } from '@/modules/accounts/service';
import { getSession } from '@/modules/auth/session';
import { es } from '@/shared/lib/i18n/es';
import { AppShell } from '@/shared/ui/app-shell/app-shell';
import { SyncStatus } from '@/shared/ui/sync-status/sync-status';
import { Toaster } from '@/shared/ui/toast';
import { TooltipProvider } from '@/shared/ui/tooltip';

// Streams in on its own so the account query never blocks the shell (Cache Components).
async function TopbarSyncStatus() {
  const session = await getSession();
  const accounts = session ? await listAccounts(session.user.id) : [];
  const syncAccounts = accounts.map((account) => ({
    label: `${es.platforms[account.platform]} · ${account.handle}`,
    status: account.status,
    lastSyncedAt: account.lastSyncedAt,
  }));
  return <SyncStatus accounts={syncAccounts} now={new Date()} />;
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <TooltipProvider>
      <AppShell
        syncStatus={
          <Suspense fallback={null}>
            <TopbarSyncStatus />
          </Suspense>
        }
      >
        {children}
      </AppShell>
      <Toaster />
    </TooltipProvider>
  );
}
