'use client';

import { ArrowUpRight, MoreHorizontal, RefreshCw, Trash2, Unplug } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';

import type { SocialAccountView } from '@/modules/accounts/types';
import { formatRelativeTime } from '@/shared/lib/dates';
import { es } from '@/shared/lib/i18n/es';
import { Button } from '@/shared/ui/button';
import { cn } from '@/shared/ui/cn';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { PlatformIcon } from '@/shared/ui/platform-icon';
import { RemoteImage } from '@/shared/ui/remote-image';
import { StatusBadge } from '@/shared/ui/status-badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';

import { handleDisconnectAccount, handleSyncAccount } from './account-handlers';
import {
  formatAbsoluteDate,
  getAccountInitials,
  manualSyncCooldownMinutes,
  mapAccountStatus,
} from './format';

type AccountCardProps = {
  account: SocialAccountView;
  timeZone: string;
  nowIso: string;
};

function AccountAvatar({ name, avatarUrl }: { name: string; avatarUrl: string | null }) {
  return (
    <RemoteImage
      src={avatarUrl}
      alt={name}
      className="size-10 shrink-0 rounded-avatar border border-border object-cover"
      fallback={
        <span
          aria-hidden
          className="flex size-10 shrink-0 items-center justify-center rounded-avatar border border-border bg-surface-2 text-xs font-medium text-text-muted"
        >
          {getAccountInitials(name)}
        </span>
      }
    />
  );
}

/** Card for one connected social account with status, sync trigger, reconnect and disconnect. */
export function AccountCard({ account, timeZone, nowIso }: AccountCardProps) {
  const router = useRouter();
  const [isSyncing, setIsSyncing] = useState(false);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const removedRef = useRef(false);
  const [nowMs, setNowMs] = useState(() => new Date(nowIso).getTime());

  const status = mapAccountStatus(account.status, isSyncing);
  const [shown, setShown] = useState({ status, changed: false });
  if (shown.status !== status) setShown({ status, changed: true });

  const now = new Date(nowMs);
  const cooldownMinutes = manualSyncCooldownMinutes(account.lastManualSyncAt, now);
  const isSyncDisabled = isSyncing || cooldownMinutes > 0;
  const reconnectHref = `/api/connect/${account.platform}?accountId=${account.id}`;
  const detailHref = `/accounts/${account.id}`;

  const lastSyncedLabel = account.lastSyncedAt
    ? es.accounts.card.lastSynced(formatRelativeTime(account.lastSyncedAt, now))
    : es.accounts.card.neverSynced;
  const absoluteSyncLabel = account.lastSyncedAt
    ? formatAbsoluteDate(account.lastSyncedAt, timeZone)
    : null;

  async function onSyncClick() {
    if (isSyncDisabled) {
      return;
    }
    setIsSyncing(true);
    try {
      await handleSyncAccount(account.id, () => {
        setNowMs(Date.now());
        router.refresh();
      });
    } finally {
      setIsSyncing(false);
    }
  }

  async function onConfirmDisconnect() {
    setIsDisconnecting(true);
    try {
      const removed = await handleDisconnectAccount(account.id, () => {
        removedRef.current = true;
        setConfirmOpen(false);
        router.refresh();
      });
      if (!removed) {
        setConfirmOpen(false);
      }
    } finally {
      setIsDisconnecting(false);
    }
  }

  const syncButton = (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      loading={isSyncing}
      disabled={isSyncDisabled}
      onClick={() => {
        void onSyncClick();
      }}
      className="min-h-11 md:min-h-8"
    >
      {!isSyncing ? <RefreshCw aria-hidden className="size-4" strokeWidth={1.5} /> : null}
      {isSyncing ? es.accounts.card.syncing : es.accounts.card.syncNow}
    </Button>
  );

  return (
    <article className="flex min-w-0 flex-col gap-4 rounded-card border border-border bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <AccountAvatar name={account.displayName} avatarUrl={account.avatarUrl} />
          <div className="min-w-0">
            <Link
              href={detailHref}
              className="touch-area block break-words text-sm font-medium leading-5 text-text hover:text-primary focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              {account.displayName}
            </Link>
            <div className="mt-0.5 flex min-w-0 items-start gap-1.5 text-xs leading-4 text-text-muted">
              <PlatformIcon platform={account.platform} className="shrink-0" />
              <span className="min-w-0 break-words">@{account.handle}</span>
            </div>
          </div>
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              ref={menuButtonRef}
              type="button"
              variant="ghost"
              size="sm"
              aria-label={es.accounts.card.menuLabel(account.displayName)}
              className="size-11 shrink-0 p-0 md:size-8"
            >
              <MoreHorizontal aria-hidden className="size-4" strokeWidth={1.5} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem asChild>
              <Link href={detailHref} className="gap-2">
                <ArrowUpRight aria-hidden className="size-4" strokeWidth={1.5} />
                {es.accounts.card.viewDetail}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href={reconnectHref} className="gap-2">
                <Unplug aria-hidden className="size-4" strokeWidth={1.5} />
                {es.accounts.card.reconnect}
              </a>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="gap-2 text-danger data-[highlighted]:text-danger"
              onSelect={() => setConfirmOpen(true)}
            >
              <Trash2 aria-hidden className="size-4" strokeWidth={1.5} />
              {es.accounts.card.disconnect}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          key={status}
          className={cn('inline-flex', shown.changed && 'animate-fade-in')}
          onAnimationEnd={() => setShown({ status, changed: false })}
        >
          <StatusBadge status={status} />
        </span>
        {absoluteSyncLabel ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="cursor-default text-xs leading-4 text-text-muted tabular-nums">
                {lastSyncedLabel}
              </span>
            </TooltipTrigger>
            <TooltipContent>{absoluteSyncLabel}</TooltipContent>
          </Tooltip>
        ) : (
          <span className="text-xs leading-4 text-text-muted">{lastSyncedLabel}</span>
        )}
      </div>

      {account.status === 'needs_reauth' ? (
        <p className="text-xs leading-4 text-warning">{es.accounts.card.needsReauthHint}</p>
      ) : null}

      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border pt-3">
        {account.status === 'needs_reauth' ? (
          <Button asChild variant="primary" size="sm" className="min-h-11 md:min-h-8">
            <a href={reconnectHref}>
              <Unplug aria-hidden className="size-4" strokeWidth={1.5} />
              {es.accounts.card.reconnect}
            </a>
          </Button>
        ) : null}

        {cooldownMinutes > 0 && !isSyncing ? (
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">{syncButton}</span>
              </TooltipTrigger>
              <TooltipContent>{es.accounts.card.syncCooldown(cooldownMinutes)}</TooltipContent>
            </Tooltip>
            <span className="text-xs leading-4 text-text-muted tabular-nums">
              {es.accounts.card.syncCooldown(cooldownMinutes)}
            </span>
          </>
        ) : (
          syncButton
        )}
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={es.accounts.disconnectDialog.title(account.displayName)}
        description={es.accounts.disconnectDialog.description}
        confirmLabel={es.accounts.disconnectDialog.confirm}
        destructive
        loading={isDisconnecting}
        onConfirm={() => {
          void onConfirmDisconnect();
        }}
        // The menu button is about to go away with the card of a disconnected account.
        returnFocusTo={() =>
          removedRef.current ? document.getElementById('main-content') : menuButtonRef.current
        }
      />
    </article>
  );
}
