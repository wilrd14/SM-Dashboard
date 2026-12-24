import type { DateRange } from '@/modules/metrics/types';

const LOCALE = 'es-ES';

const oneDecimal = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 });
const exact = new Intl.NumberFormat(LOCALE, { useGrouping: 'always' });
const percent = new Intl.NumberFormat(LOCALE, { style: 'percent', maximumFractionDigits: 1 });
const signedPercent = new Intl.NumberFormat(LOCALE, {
  style: 'percent',
  maximumFractionDigits: 1,
  signDisplay: 'exceptZero',
});
const dayMonth = new Intl.DateTimeFormat(LOCALE, {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const dayMonthYear = new Intl.DateTimeFormat(LOCALE, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

// Intl adds a dot to some short months ("sept."); the Brief writes them without it.
const noDot = (text: string) => text.replace(/\./g, '');
const toDate = (day: string) => new Date(`${day}T00:00:00Z`);

/** Big numbers abbreviated as the Brief asks (§10): 12,4 k · 1,3 M (non-breaking space). */
export function formatCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${oneDecimal.format(value / 1_000_000)}\u00a0M`;
  if (abs >= 1_000) return `${oneDecimal.format(value / 1_000)}\u00a0k`;
  return oneDecimal.format(value);
}

/** Exact value with thousands separators, for tooltips and tables. */
export function formatExact(value: number): string {
  return exact.format(value);
}

/** A 0–1 fraction as a percent with one decimal. */
export function formatPercent(fraction: number): string {
  return percent.format(fraction);
}

export type ChangeDirection = 'up' | 'down' | 'flat';
export type FormattedChange = { direction: ChangeDirection; text: string };

/** Signed change for a KPI; null when the service had nothing to compare against. */
export function formatChange(change: number | null): FormattedChange | null {
  if (change === null) return null;
  // The sign Intl prints follows the rounded value, so "0 %" is never up or down.
  const signs = signedPercent.formatToParts(change).map((part) => part.type);
  const direction: ChangeDirection = signs.includes('plusSign')
    ? 'up'
    : signs.includes('minusSign')
      ? 'down'
      : 'flat';
  return { direction, text: signedPercent.format(change).replace(/[\u00a0\u202f]/g, ' ') };
}

/** "20 nov – 19 dic 2026"; both years when the range crosses a new year. */
export function formatPeriod({ from, to }: DateRange): string {
  const end = noDot(dayMonthYear.format(toDate(to)));
  const start = noDot(
    from.slice(0, 4) === to.slice(0, 4)
      ? dayMonth.format(toDate(from))
      : dayMonthYear.format(toDate(from)),
  );
  return `${start} – ${end}`;
}

/** "5 dic", for chart axes and table rows. */
export function formatDay(day: string): string {
  return noDot(dayMonth.format(toDate(day)));
}
