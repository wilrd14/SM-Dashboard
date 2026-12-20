import type { ReactNode } from 'react';

import { es } from '@/shared/lib/i18n/es';

/** Centered card (max 400 px) with the text logo, shared by login and register (Brief §12.1). */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-bg px-4 py-12 text-text md:px-6">
      <div className="flex w-full max-w-100 flex-col gap-6">
        <p className="text-center text-lg font-medium leading-7 text-text">{es.appName}</p>
        <div className="rounded-card border border-border bg-surface p-6 md:p-8">{children}</div>
      </div>
    </main>
  );
}
