import { Suspense, type ReactNode } from 'react';

import { listAccounts } from '@/modules/accounts/service';
import { getSession } from '@/modules/auth/session';
import { NotificationBell } from '@/modules/notifications/components/notification-bell';
import { countUnread, listRecent } from '@/modules/notifications/service';
import { es } from '@/shared/lib/i18n/es';
import { AppShell } from '@/shared/ui/app-shell/app-shell';
import { Skeleton } from '@/shared/ui/skeleton';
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

async function TopbarNotifications() {
  const session = await getSession();
  if (!session) return null;
  const [rows, unread] = await Promise.all([
    listRecent(session.user.id),
    countUnread(session.user.id),
  ]);
  const notifications = rows.map((row) => ({
    id: row.id,
    type: row.type,
    message: row.message,
    link: row.link,
    createdAt: row.createdAt,
    read: row.readAt !== null,
  }));
  return <NotificationBell notifications={notifications} unread={unread} now={new Date()} />;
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
        notifications={
          <Suspense fallback={<Skeleton className="size-11 md:size-9" />}>
            <TopbarNotifications />
          </Suspense>
        }
      >
        {children}
      </AppShell>
      <Toaster />
    </TooltipProvider>
  );
}
