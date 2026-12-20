import { ArrowLeft, ExternalLink } from 'lucide-react';
import Link from 'next/link';

import {
  cssImageUrl,
  initialsOf,
  safeExternalUrl,
} from '@/modules/metrics/components/account-detail-data';
import type { AccountSummaryWithRate } from '@/modules/metrics/types';
import { es } from '@/shared/lib/i18n/es';
import { PlatformIcon } from '@/shared/ui/platform-icon';
import { StatusBadge, type AccountStatus } from '@/shared/ui/status-badge';
import { formatRelative } from '@/shared/ui/sync-status/sync-status';

type AccountDetailHeaderProps = {
  account: AccountSummaryWithRate;
  now: Date;
  timeZone: string;
};

const BADGE_STATUS: Record<AccountSummaryWithRate['status'], AccountStatus> = {
  active: 'active',
  needs_reauth: 'needs_reconnect',
  error: 'error',
};

function Avatar({ account }: { account: AccountSummaryWithRate }) {
  const url = safeExternalUrl(account.avatarUrl);
  const label = es.pages.accountDetail.avatar(account.displayName);
  if (url) {
    return (
      <span
        role="img"
        aria-label={label}
        className="size-12 shrink-0 rounded-avatar bg-surface-2 bg-cover bg-center"
        style={{ backgroundImage: cssImageUrl(url) }}
      />
    );
  }
  return (
    <span
      role="img"
      aria-label={label}
      className="flex size-12 shrink-0 items-center justify-center rounded-avatar bg-surface-2 text-sm leading-5 font-medium text-text-muted"
    >
      <span aria-hidden>{initialsOf(account.displayName)}</span>
    </span>
  );
}

/** Avatar, name, network, profile link, status and last sync (Brief §12.4). */
export function AccountDetailHeader({ account, now, timeZone }: AccountDetailHeaderProps) {
  const profileUrl = safeExternalUrl(account.profileUrl);
  const handle = account.handle.startsWith('@') ? account.handle : `@${account.handle}`;
  const synced = account.lastSyncedAt
    ? formatRelative(account.lastSyncedAt, now)
    : es.syncStatus.never;
  const exactSync = account.lastSyncedAt
    ? new Intl.DateTimeFormat('es-ES', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone,
      }).format(account.lastSyncedAt)
    : undefined;

  return (
    <div className="flex flex-col gap-3">
      <Link
        href="/accounts"
        className="inline-flex min-h-11 w-fit items-center gap-2 rounded-control text-sm leading-5 text-text-muted hover:text-text md:min-h-8"
      >
        <ArrowLeft aria-hidden className="size-4" strokeWidth={1.5} />
        {es.pages.accountDetail.backToAccounts}
      </Link>
      <div className="flex flex-wrap items-center gap-4">
        <Avatar account={account} />
        <div className="flex min-w-0 flex-1 basis-48 flex-col gap-1">
          <h1 className="text-2xl leading-8 font-medium break-words text-text">
            {account.displayName}
          </h1>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm leading-5 text-text-muted">
            <span className="inline-flex items-center gap-1.5">
              <PlatformIcon platform={account.platform} />
              {es.platforms[account.platform]}
            </span>
            <span aria-hidden>·</span>
            <span className="break-all">{handle}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <StatusBadge status={BADGE_STATUS[account.status]} />
          <p className="font-mono text-xs leading-4 text-text-muted" title={exactSync}>
            {es.pages.accountDetail.lastSync(synced)}
          </p>
          {profileUrl ? (
            <a
              href={profileUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-control text-sm leading-5 font-medium text-primary hover:underline md:min-h-8"
            >
              {es.pages.accountDetail.profileLink}
              <ExternalLink aria-hidden className="size-4" strokeWidth={1.5} />
              <span className="sr-only">{es.pages.accountDetail.opensNewTab}</span>
            </a>
          ) : null}
        </div>
      </div>
    </div>
  );
}
