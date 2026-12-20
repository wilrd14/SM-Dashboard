'use client';

import { es } from '@/shared/lib/i18n/es';
import { cn } from '@/shared/ui/cn';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';

export type SyncAccount = {
  /** "Instagram · @marca" */
  label: string;
  status: 'active' | 'needs_reauth' | 'error';
  lastSyncedAt: Date | null;
};

export type SyncSummary = {
  tone: 'ok' | 'warning';
  upToDate: number;
  total: number;
  lastSyncedAt: Date | null;
  affected: string[];
};

const relative = new Intl.RelativeTimeFormat('es-ES', { numeric: 'always', style: 'short' });

/** "hace 12 min", "hace 2 h", "hace 3 días". */
export function formatRelative(date: Date, now: Date): string {
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return es.syncStatus.justNow;
  if (minutes < 60) return relative.format(-minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return relative.format(-hours, 'hour');
  return relative.format(-Math.floor(hours / 24), 'day');
}

/** An account is "up to date" while it is active; reconnect or error puts the status on warning. */
export function summarizeSync(accounts: SyncAccount[]): SyncSummary {
  const affected = accounts.filter((account) => account.status !== 'active');
  const times = accounts.flatMap((account) => (account.lastSyncedAt ? [account.lastSyncedAt] : []));
  const last = times.reduce<Date | null>((max, time) => (max && max >= time ? max : time), null);
  return {
    tone: affected.length > 0 ? 'warning' : 'ok',
    upToDate: accounts.length - affected.length,
    total: accounts.length,
    lastSyncedAt: last,
    affected: affected.map((account) => account.label),
  };
}

type SyncStatusProps = { accounts: SyncAccount[]; now: Date };

export function SyncStatus({ accounts, now }: SyncStatusProps) {
  if (accounts.length === 0) return null;
  const summary = summarizeSync(accounts);
  const when = summary.lastSyncedAt ? formatRelative(summary.lastSyncedAt, now) : null;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          data-tone={summary.tone}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-control px-1 md:min-h-9 md:gap-2 md:px-2 font-mono text-xs leading-4 text-text-muted hover:bg-surface-2"
        >
          <span
            aria-hidden
            className={cn(
              'size-2 shrink-0 rounded-avatar',
              summary.tone === 'ok' ? 'bg-success' : 'bg-warning',
            )}
          />
          <span className="whitespace-nowrap">
            <span className="sr-only">{es.syncStatus.label}: </span>
            {when === null ? (
              es.syncStatus.never
            ) : (
              <>
                <span className="hidden md:inline">{es.syncStatus.synced} </span>
                {when}
              </>
            )}
            <span className="hidden md:inline">
              {' · '}
              {es.syncStatus.upToDate(summary.upToDate, summary.total)}
            </span>
          </span>
        </button>
      </TooltipTrigger>
      <TooltipContent align="start" className="max-w-72">
        {summary.affected.length === 0 ? (
          es.syncStatus.allOk
        ) : (
          <>
            <p>{es.syncStatus.affected}</p>
            <ul>
              {summary.affected.map((label) => (
                <li key={label}>{label}</li>
              ))}
            </ul>
          </>
        )}
      </TooltipContent>
    </Tooltip>
  );
}
