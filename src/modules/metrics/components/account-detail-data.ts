import type { RangeDays } from '@/modules/metrics/types';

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
