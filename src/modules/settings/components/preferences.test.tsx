import { renderToStaticMarkup } from 'react-dom/server';
import { toast as sonnerToast } from 'sonner';
import { describe, expect, it, vi } from 'vitest';

import {
  ThemePicker,
  notifyThemeSave,
  prefersDarkClass,
} from '@/modules/settings/components/theme-picker';
import { TimezonePicker, filterTimeZones } from '@/modules/settings/components/timezone-picker';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock('@/modules/settings/actions', () => ({ updatePreferencesAction: vi.fn() }));

const ZONES = ['UTC', 'America/Argentina/Buenos_Aires', 'Europe/Madrid', 'Europe/London'];

describe('filterTimeZones', () => {
  it('returns every zone for an empty query', () => {
    expect(filterTimeZones(ZONES, '  ')).toEqual(ZONES);
  });

  it('matches case-insensitively and treats spaces as underscores', () => {
    expect(filterTimeZones(ZONES, 'buenos aires')).toEqual(['America/Argentina/Buenos_Aires']);
    expect(filterTimeZones(ZONES, 'EUROPE')).toEqual(['Europe/Madrid', 'Europe/London']);
  });
});

describe('prefersDarkClass', () => {
  it.each([
    ['dark', false, true],
    ['light', true, false],
    ['system', true, true],
    ['system', false, false],
  ] as const)('%s with OS dark=%s → %s', (theme, osDark, expected) => {
    expect(prefersDarkClass(theme, osDark)).toBe(expected);
  });
});

describe('notifyThemeSave', () => {
  it('keeps one toast per outcome however many times the theme changes', () => {
    for (const saved of [true, true, false, true, false]) notifyThemeSave(saved);
    expect(sonnerToast.getToasts()).toHaveLength(2);
  });
});

describe('ThemePicker', () => {
  it('renders the three options as a labelled radio group with the current one checked', () => {
    const html = renderToStaticMarkup(<ThemePicker value="dark" />);
    expect(html).toMatch(/<fieldset[^>]*><legend[^>]*>Tema<\/legend>/);
    expect(html.match(/type="radio"/g)).toHaveLength(3);
    expect(html).toMatch(/checked=""[^>]*value="dark"/);
    expect(html).toContain('Claro');
    expect(html).toContain('Oscuro');
    expect(html).toContain('Sistema');
  });
});

describe('TimezonePicker', () => {
  it('has a labelled search box and marks the current zone', () => {
    const html = renderToStaticMarkup(<TimezonePicker value="Europe/Madrid" zones={ZONES} />);
    expect(html).toContain('Buscar zona horaria');
    expect(html).toContain('Actual: Europe/Madrid');
    expect(html).toMatch(/aria-pressed="true"[^>]*>.*Europe\/Madrid/);
  });
});
