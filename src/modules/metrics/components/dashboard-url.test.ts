import { describe, expect, it } from 'vitest';

import { dashboardHref, togglePlatform } from '@/modules/metrics/components/dashboard-url';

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

describe('togglePlatform', () => {
  it('adds and removes a network keeping the canonical order', () => {
    expect(togglePlatform(['x'], 'instagram')).toEqual(['instagram', 'x']);
    expect(togglePlatform(['instagram', 'x'], 'x')).toEqual(['instagram']);
  });
});
