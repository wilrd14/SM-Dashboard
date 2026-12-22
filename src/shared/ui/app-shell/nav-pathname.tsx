'use client';

import { usePathname } from 'next/navigation';
import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from 'react';

/** Path the HTML was rendered for; null on the server, where `usePathname` already gives it. */
const InitialPathnameContext = createContext<string | null>(null);

const subscribe = () => () => undefined;

/** Must sit outside the navigation's Suspense boundaries, so it hydrates before any navigation. */
export function NavPathnameProvider({ children }: { children: ReactNode }) {
  const [initialPathname] = useState(() =>
    typeof window === 'undefined' ? null : window.location.pathname,
  );
  return <InitialPathnameContext value={initialPathname}>{children}</InitialPathnameContext>;
}

/**
 * Current path for the navigation. The menus can hydrate after the user has already navigated, and
 * React keeps server attributes that differ on hydration, so they hydrate with the initial path.
 */
export function useNavPathname(): string {
  const pathname = usePathname();
  const initialPathname = useContext(InitialPathnameContext);
  return useSyncExternalStore(
    subscribe,
    () => pathname,
    () => initialPathname ?? pathname,
  );
}
