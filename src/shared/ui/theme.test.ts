import { describe, expect, it } from 'vitest';

import { parseThemePreference } from '@/shared/ui/theme';

describe('parseThemePreference', () => {
  it('accepts light, dark and system', () => {
    expect(parseThemePreference('light')).toBe('light');
    expect(parseThemePreference('dark')).toBe('dark');
    expect(parseThemePreference('system')).toBe('system');
  });

  it('falls back to system for missing or unknown values', () => {
    expect(parseThemePreference(undefined)).toBe('system');
    expect(parseThemePreference('sepia')).toBe('system');
  });
});
