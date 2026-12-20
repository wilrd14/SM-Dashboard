import type { ConnectErrorCode, SocialAccountStatus } from '@/modules/accounts/types';
import type { Platform } from '@/modules/providers/types';
import { isValidTimeZone } from '@/shared/lib/dates';
import type { ErrorCode } from '@/shared/lib/errors';
import { es } from '@/shared/lib/i18n/es';
import type { AccountStatus } from '@/shared/ui/status-badge';

/** Main networks always listed in the Connect dialog (Brief §12.3). */
export const PLATFORM_ORDER: readonly Platform[] = [
  'instagram',
  'facebook',
  'x',
  'linkedin',
  'tiktok',
  'youtube',
];

/** Matches `MANUAL_SYNC_INTERVAL_MS` in `metrics/sync-service.ts`. */
export const MANUAL_SYNC_COOLDOWN_MS = 5 * 60_000;

export type PlatformOption = {
  platform: Platform;
  configured: boolean;
};

const CONNECT_ERROR_CODES: readonly ConnectErrorCode[] = [
  'oauth_state',
  'not_configured',
  'oauth_denied',
  'oauth_failed',
  'account_mismatch',
  'not_found',
];

const RELATIVE_FORMATTER = new Intl.RelativeTimeFormat('es-ES', {
  numeric: 'always',
  style: 'short',
});

/** Maps a stored account status (and active sync state) to the StatusBadge variant. */
export function mapAccountStatus(status: SocialAccountStatus, isSyncing = false): AccountStatus {
  if (isSyncing) {
    return 'syncing';
  }
  if (status === 'needs_reauth') {
    return 'needs_reconnect';
  }
  return status;
}

/** Formats a past timestamp as short relative Spanish text (e.g. "hace 2 h"). */
export function formatRelativeTime(date: Date, now: Date): string {
  const diffMs = now.getTime() - date.getTime();
  if (diffMs < 60_000) {
    return es.accounts.relativeTime.justNow;
  }
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 60) {
    return RELATIVE_FORMATTER.format(-minutes, 'minute');
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return RELATIVE_FORMATTER.format(-hours, 'hour');
  }
  const days = Math.floor(hours / 24);
  return RELATIVE_FORMATTER.format(-days, 'day');
}

/** Formats an absolute timestamp in es-ES with the user's IANA timezone (Brief §10). */
export function formatAbsoluteDate(date: Date, timeZone: string): string {
  const safeZone = isValidTimeZone(timeZone) ? timeZone : 'UTC';
  return new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: safeZone,
    timeZoneName: 'short',
  }).format(date);
}

/** Extracts up to two uppercase initials for the account avatar fallback. */
export function getAccountInitials(displayName: string): string {
  const parts = displayName
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0);
  if (parts.length === 0) {
    return '??';
  }
  if (parts.length === 1) {
    return (parts[0] ?? '').slice(0, 2).toUpperCase();
  }
  return `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}`.toUpperCase();
}

/** Remaining whole minutes before manual sync is allowed again, or 0 when ready. */
export function manualSyncCooldownMinutes(lastManualSyncAt: Date | null, now: Date): number {
  if (!lastManualSyncAt) {
    return 0;
  }
  const remainingMs = MANUAL_SYNC_COOLDOWN_MS - (now.getTime() - lastManualSyncAt.getTime());
  if (remainingMs <= 0) {
    return 0;
  }
  return Math.ceil(remainingMs / 60_000);
}

/** Returns Spanish copy for a callback `?error=` code, or null if unknown. */
export function connectErrorMessage(code: string | undefined): string | null {
  if (!code) {
    return null;
  }
  const match = CONNECT_ERROR_CODES.find((known) => known === code);
  return match ? es.accounts.toasts.connectErrors[match] : null;
}

/** Returns Spanish copy for every error code returned by `syncAccountNow`. */
export function syncErrorMessage(code: ErrorCode): string {
  return es.accounts.toasts.syncErrors[code];
}

/** Builds the ordered list of networks for the connect dialog, including `mock` only if registered. */
export function buildPlatformOptions(registered: readonly PlatformOption[]): PlatformOption[] {
  const configuredMap = new Map(registered.map((item) => [item.platform, item.configured]));
  const options: PlatformOption[] = PLATFORM_ORDER.map((platform) => ({
    platform,
    configured: configuredMap.get(platform) ?? false,
  }));
  if (configuredMap.has('mock')) {
    options.push({ platform: 'mock', configured: configuredMap.get('mock') ?? false });
  }
  return options;
}
