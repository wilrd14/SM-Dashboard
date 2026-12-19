import { describe, expect, it } from 'vitest';

import { isValidTimeZone, localDateTimeToUtc } from '@/shared/lib/dates';

describe('dates', () => {
  it('validates IANA time zones', () => {
    expect(isValidTimeZone('Europe/Madrid')).toBe(true);
    expect(isValidTimeZone('Not/AZone')).toBe(false);
  });

  it('converts local time across the Madrid DST change', () => {
    // Last Sunday of March 2026 is the 29th. Clocks jump from 02:00 to 03:00.
    expect(localDateTimeToUtc('2026-03-29T01:30:00', 'Europe/Madrid').toISOString()).toBe(
      '2026-03-29T00:30:00.000Z',
    );
    expect(localDateTimeToUtc('2026-03-29T03:30:00', 'Europe/Madrid').toISOString()).toBe(
      '2026-03-29T01:30:00.000Z',
    );
  });

  it('rejects invalid input', () => {
    expect(() => localDateTimeToUtc('29/03/2026', 'Europe/Madrid')).toThrow(/Invalid local/);
    expect(() => localDateTimeToUtc('2026-03-29T01:30', 'Nope')).toThrow(/Invalid time zone/);
  });
});

describe('local time without seconds', () => {
  it('treats omitted seconds as zero', () => {
    expect(localDateTimeToUtc('2026-01-15T12:00', 'UTC').toISOString()).toBe(
      '2026-01-15T12:00:00.000Z',
    );
  });
});
