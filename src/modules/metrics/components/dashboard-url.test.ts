import { describe, expect, it } from 'vitest';

import {
  dashboardHref,
  exportHref,
  togglePlatform,
} from '@/modules/metrics/components/dashboard-url';

describe('dashboardHref', () => {
  it('writes range and networks as the Brief shows', () => {
    expect(dashboardHref({ range: 30, platforms: ['instagram', 'x'] })).toBe(
      '/dashboard?range=30&platforms=instagram,x',
    );
  });

  it('leaves out an empty network filter', () => {
    expect(dashboardHref({ range: 7, platforms: [] })).toBe('/dashboard?range=7');
  });
});

describe('exportHref', () => {
  const range = { from: '2026-12-14', to: '2026-12-20' };

  it('keeps the active range and networks', () => {
    expect(exportHref(range, ['instagram', 'x'])).toBe(
      '/api/export/metrics?from=2026-12-14&to=2026-12-20&platforms=instagram,x',
    );
    expect(exportHref(range, [])).toBe('/api/export/metrics?from=2026-12-14&to=2026-12-20');
  });
});

describe('togglePlatform', () => {
  it('adds and removes a network keeping the canonical order', () => {
    expect(togglePlatform(['x'], 'instagram')).toEqual(['instagram', 'x']);
    expect(togglePlatform(['instagram', 'x'], 'x')).toEqual(['instagram']);
  });
});
