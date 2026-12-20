import { TriangleAlert } from 'lucide-react';

import { es } from '@/shared/lib/i18n/es';
import type { Platform } from '@/shared/ui/platform-icon';

type ReauthAccount = { id: string; platform: Platform; handle: string };

/** One warning banner per account that needs reconnecting (Brief §7). */
export function ReauthBanners({ accounts }: { accounts: ReauthAccount[] }) {
  if (accounts.length === 0) return null;
  return (
    <ul className="flex flex-col gap-2">
      {accounts.map((account) => (
        <li
          key={account.id}
          className="flex flex-wrap items-center gap-3 rounded-card border border-warning bg-surface px-4 py-3 text-sm leading-5 text-text"
        >
          <TriangleAlert aria-hidden className="size-4 shrink-0 text-warning" strokeWidth={1.5} />
          <p className="min-w-0 flex-1 basis-56">
            {es.pages.dashboard.reauth(es.platforms[account.platform], account.handle)}
          </p>
          {/* A plain link: the connect route redirects to the network, nothing to prefetch. */}
          <a
            href={`/api/connect/${account.platform}?accountId=${account.id}`}
            className="inline-flex min-h-11 items-center rounded-control px-2 font-medium text-primary hover:underline md:min-h-8"
          >
            {es.pages.dashboard.reconnect}
          </a>
        </li>
      ))}
    </ul>
  );
}
