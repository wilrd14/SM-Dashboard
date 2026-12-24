import { Suspense, type ReactNode } from 'react';

import { BottomBar } from '@/shared/ui/app-shell/bottom-bar';
import { NavPathnameProvider } from '@/shared/ui/app-shell/nav-pathname';
import { Sidebar } from '@/shared/ui/app-shell/sidebar';
import { SkipLink } from '@/shared/ui/app-shell/skip-link';
import { Topbar } from '@/shared/ui/app-shell/topbar';

type AppShellProps = {
  children: ReactNode;
  syncStatus?: ReactNode;
  notifications?: ReactNode;
};

export function AppShell({ children, syncStatus, notifications }: AppShellProps) {
  return (
    <NavPathnameProvider>
      <div className="flex min-h-dvh bg-bg text-text">
        <SkipLink />
        <Suspense fallback={<div className="hidden shrink-0 md:block md:w-16 lg:w-60" />}>
          <Sidebar />
        </Suspense>
        <div className="flex min-w-0 flex-1 flex-col pb-16 md:pb-0">
          <Topbar syncStatus={syncStatus} notifications={notifications} />
          <main
            id="main-content"
            tabIndex={-1}
            className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 outline-none md:px-6"
          >
            {children}
          </main>
        </div>
        <Suspense fallback={null}>
          <BottomBar />
        </Suspense>
      </div>
    </NavPathnameProvider>
  );
}
