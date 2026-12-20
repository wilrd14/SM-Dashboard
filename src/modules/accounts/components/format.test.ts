import { describe, expect, it } from 'vitest';

import type { ErrorCode } from '@/shared/lib/errors';
import { es } from '@/shared/lib/i18n/es';

import {
  buildPlatformOptions,
  connectErrorMessage,
  formatAbsoluteDate,
  formatRelativeTime,
  getAccountInitials,
  manualSyncCooldownMinutes,
  mapAccountStatus,
  syncErrorMessage,
} from './format';

const NOW = new Date('2026-12-20T12:00:00Z');

describe('mapAccountStatus', () => {
  it('maps database statuses to StatusBadge statuses', () => {
    expect(mapAccountStatus('active')).toBe('active');
    expect(mapAccountStatus('needs_reauth')).toBe('needs_reconnect');
    expect(mapAccountStatus('error')).toBe('error');
  });

  it('returns syncing when a manual sync is running regardless of stored status', () => {
    expect(mapAccountStatus('active', true)).toBe('syncing');
    expect(mapAccountStatus('error', true)).toBe('syncing');
    expect(mapAccountStatus('needs_reauth', true)).toBe('syncing');
  });
});

describe('formatRelativeTime', () => {
  it('formats dates less than a minute ago as just now', () => {
    expect(formatRelativeTime(new Date(NOW.getTime() - 15_000), NOW)).toBe(
      es.accounts.relativeTime.justNow,
    );
  });

  it('formats minutes, hours and days ago in Spanish', () => {
    expect(formatRelativeTime(new Date(NOW.getTime() - 12 * 60_000), NOW)).toMatch(/12\s*min/i);
    expect(formatRelativeTime(new Date(NOW.getTime() - 2 * 3_600_000), NOW)).toMatch(/2\s*h/i);
    expect(formatRelativeTime(new Date(NOW.getTime() - 3 * 86_400_000), NOW)).toMatch(/3\s*d/i);
  });
});

describe('formatAbsoluteDate', () => {
  it('formats an absolute date in es-ES using the given IANA timezone', () => {
    const formatted = formatAbsoluteDate(new Date('2026-12-20T12:00:00Z'), 'Europe/Madrid');
    expect(formatted).toContain('2026');
    expect(formatted).toMatch(/13:00/);
  });

  it('falls back to UTC when the timezone is invalid', () => {
    const formatted = formatAbsoluteDate(new Date('2026-12-20T12:00:00Z'), 'Invalid/Zone');
    expect(formatted).toMatch(/12:00/);
    expect(formatted).toContain('UTC');
  });
});

describe('getAccountInitials', () => {
  it('builds up to two uppercase initials from the display name', () => {
    expect(getAccountInitials('Cuenta demo')).toBe('CD');
    expect(getAccountInitials('Marca Principal Oficial')).toBe('MP');
    expect(getAccountInitials('instagram')).toBe('IN');
    expect(getAccountInitials('  ')).toBe('??');
  });
});

describe('manualSyncCooldownMinutes', () => {
  it('returns 0 when never synced manually or cooldown expired', () => {
    expect(manualSyncCooldownMinutes(null, NOW)).toBe(0);
    expect(manualSyncCooldownMinutes(new Date(NOW.getTime() - 5 * 60_000), NOW)).toBe(0);
    expect(manualSyncCooldownMinutes(new Date(NOW.getTime() - 6 * 60_000), NOW)).toBe(0);
  });

  it('rounds remaining minutes up during the 5-minute window', () => {
    expect(manualSyncCooldownMinutes(NOW, NOW)).toBe(5);
    expect(manualSyncCooldownMinutes(new Date(NOW.getTime() - 60_000), NOW)).toBe(4);
    expect(manualSyncCooldownMinutes(new Date(NOW.getTime() - 4 * 60_000 - 50_000), NOW)).toBe(1);
  });
});

describe('connectErrorMessage', () => {
  it.each([
    'oauth_state',
    'not_configured',
    'oauth_denied',
    'oauth_failed',
    'account_mismatch',
    'not_found',
  ] as const)('returns the Spanish message for %s', (code) => {
    const message = connectErrorMessage(code);
    expect(message).toBe(es.accounts.toasts.connectErrors[code]);
    expect(message).not.toBe(code);
  });

  it('returns null for unknown error codes', () => {
    expect(connectErrorMessage('something_else')).toBeNull();
    expect(connectErrorMessage(undefined)).toBeNull();
  });
});

describe('syncErrorMessage', () => {
  const codes: ErrorCode[] = [
    'VALIDATION',
    'UNAUTHORIZED',
    'NOT_FOUND',
    'CONFLICT',
    'RATE_LIMITED',
    'PROVIDER_AUTH',
    'PROVIDER_TEMPORARY',
    'PROVIDER_PERMANENT',
    'INTERNAL',
  ];

  it('maps every ErrorCode to a non-empty Spanish message without exposing the code', () => {
    for (const code of codes) {
      const message = syncErrorMessage(code);
      expect(message.length).toBeGreaterThan(0);
      expect(message).not.toBe(code);
    }
  });
});

describe('buildPlatformOptions', () => {
  it('always lists the 6 main networks and omits mock when not registered', () => {
    const options = buildPlatformOptions([]);
    expect(options.map((option) => option.platform)).toEqual([
      'instagram',
      'facebook',
      'x',
      'linkedin',
      'tiktok',
      'youtube',
    ]);
    expect(options.every((option) => option.configured === false)).toBe(true);
  });

  it('includes mock only when registered and preserves configured flags', () => {
    const options = buildPlatformOptions([
      { platform: 'instagram', configured: true },
      { platform: 'mock', configured: true },
    ]);
    expect(options).toHaveLength(7);
    expect(options.find((option) => option.platform === 'instagram')?.configured).toBe(true);
    expect(options.find((option) => option.platform === 'facebook')?.configured).toBe(false);
    expect(options.find((option) => option.platform === 'mock')?.configured).toBe(true);
  });
});
