import { Bell } from 'lucide-react';
import type { ReactNode } from 'react';

import { es } from '@/shared/lib/i18n/es';
import { UserMenu } from '@/shared/ui/app-shell/user-menu';

type TopbarProps = {
  syncStatus?: ReactNode;
  notifications?: ReactNode;
};

export function Topbar({ syncStatus, notifications }: TopbarProps) {
  return (
    <header className="flex h-14 items-center justify-between gap-3 border-b border-border bg-surface px-4 md:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <p className="truncate text-sm font-medium leading-5 text-text md:hidden">{es.appName}</p>
        <div data-slot="sync-status">{syncStatus}</div>
      </div>
      <div className="flex items-center gap-2">
        <div data-slot="notifications">
          {notifications ?? (
            <button
              type="button"
              aria-label={es.topbar.notifications}
              className="inline-flex size-11 items-center justify-center rounded-control text-text hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus md:size-9"
            >
              <Bell aria-hidden className="size-4.5" strokeWidth={1.5} />
            </button>
          )}
        </div>
        <UserMenu />
      </div>
    </header>
  );
}
