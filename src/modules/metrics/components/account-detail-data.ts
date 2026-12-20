import type { RangeDays } from '@/modules/metrics/types';
import { es } from '@/shared/lib/i18n/es';

/** `/accounts/{id}?range=30`: the range lives in the URL, as on the dashboard. */
export function accountDetailHref(accountId: string, range: RangeDays): string {
  return `/accounts/${encodeURIComponent(accountId)}?range=${range}`;
}

/** Only http(s) links are rendered; anything else (e.g. `javascript:`) is dropped. */
export function safeExternalUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? value : null;
  } catch {
    return null;
  }
}

/** Up to two initials for the avatar fallback (Brief §5.4). */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const initials = words
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? '')
    .join('')
    .toUpperCase();
  return initials || '?';
}

/** A CSS `url()` value that cannot break out of the quoted string. */
export function cssImageUrl(url: string): string {
  return `url("${url.replace(/["\\\n\r]/g, (char) => encodeURIComponent(char))}")`;
}

const LOCALE = 'es-ES';
const noDot = (text: string) => text.replace(/\./g, '');

/** "11 dic 2026" in the user's time zone. */
export function formatPostDate(date: Date, timeZone: string): string {
  return noDot(
    new Intl.DateTimeFormat(LOCALE, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone,
    }).format(date),
  );
}

/** "11 dic 2026, 12:00 AST" for the tooltip of a post date. */
export function formatPostDateTime(date: Date, timeZone: string): string {
  return noDot(
    new Intl.DateTimeFormat(LOCALE, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone,
      timeZoneName: 'short',
    }).format(date),
  );
}

const relative = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'always', style: 'short' });

/** "hace 12 min", "hace 2 h", "hace 3 días"; same wording as SyncStatus in the topbar. */
export function formatRelativeTime(date: Date, now: Date): string {
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return es.syncStatus.justNow;
  if (minutes < 60) return relative.format(-minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return relative.format(-hours, 'hour');
  return relative.format(-Math.floor(hours / 24), 'day');
}

export function sumNullable(values: (number | null)[]): number | null {
  return values.reduce<number | null>(
    (total, value) => (value === null ? total : (total ?? 0) + value),
    null,
  );
}

export function latestValue(values: (number | null)[]): number | null {
  for (let index = values.length - 1; index >= 0; index -= 1) {
    const value = values[index];
    if (value !== null && value !== undefined) return value;
  }
  return null;
}
