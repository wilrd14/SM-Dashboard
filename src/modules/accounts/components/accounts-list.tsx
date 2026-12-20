import { Link2 } from 'lucide-react';

import type { SocialAccountView } from '@/modules/accounts/types';
import { es } from '@/shared/lib/i18n/es';
import { EmptyState } from '@/shared/ui/empty-state';

import { AccountCard } from './account-card';
import { ConnectAccountDialog } from './connect-account-dialog';
import type { PlatformOption } from './format';

type AccountsListProps = {
  accounts: readonly SocialAccountView[];
  platforms: readonly PlatformOption[];
  timeZone: string;
  nowIso: string;
};

/** Displays the responsive grid of connected accounts or the Brief §7 empty state. */
export function AccountsList({ accounts, platforms, timeZone, nowIso }: AccountsListProps) {
  if (accounts.length === 0) {
    return (
      <EmptyState
        icon={Link2}
        title={es.accounts.empty.title}
        description={es.accounts.empty.description}
        action={<ConnectAccountDialog platforms={platforms} triggerLabel={es.accounts.empty.cta} />}
      />
    );
  }

  return (
    <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 lg:grid-cols-3">
      {accounts.map((account) => (
        <AccountCard key={account.id} account={account} timeZone={timeZone} nowIso={nowIso} />
      ))}
    </div>
  );
}
