import { describe, expect, it } from 'vitest';

import {
  DEFAULT_RANGE,
  PLATFORMS,
  parseAccountDetailParams,
  parseDashboardParams,
  parsePlatforms,
  parsePostsParams,
} from '@/modules/metrics/schemas';

describe('parseDashboardParams', () => {
  it('defaults to 30 days and all networks', () => {
    expect(DEFAULT_RANGE).toBe(30);
    expect(parseDashboardParams(undefined)).toEqual({ range: 30, platforms: [] });
    expect(parseDashboardParams({})).toEqual({ range: 30, platforms: [] });
  });

  it('accepts 7, 30 and 90 and falls back on anything else', () => {
    expect(parseDashboardParams({ range: '7' }).range).toBe(7);
    expect(parseDashboardParams({ range: ['90', '7'] }).range).toBe(90);
    expect(parseDashboardParams({ range: '15' }).range).toBe(30);
    expect(parseDashboardParams({ range: 'abc' }).range).toBe(30);
  });

  it('ignores unknown networks', () => {
    expect(parseDashboardParams({ platforms: 'myspace' }).platforms).toEqual([]);
    expect(parseDashboardParams({ platforms: 'x,myspace' }).platforms).toEqual(['x']);
  });
});

describe('parsePlatforms', () => {
  it('reads comma lists and repeated keys, deduplicated in a fixed order', () => {
    expect(parsePlatforms(['youtube', 'Instagram, x', 'x'])).toEqual(['instagram', 'x', 'youtube']);
  });

  it('lists every platform of the database enum', () => {
    expect(PLATFORMS).toEqual([
      'instagram',
      'facebook',
      'x',
      'linkedin',
      'tiktok',
      'youtube',
      'mock',
    ]);
  });
});

describe('parseAccountDetailParams', () => {
  it('falls back to 30 days', () => {
    expect(parseAccountDetailParams({ range: '90' })).toEqual({ range: 90 });
    expect(parseAccountDetailParams({ range: '1' })).toEqual({ range: 30 });
  });
});

describe('parsePostsParams', () => {
  it('defaults to all posts, newest first, page 1', () => {
    expect(parsePostsParams({})).toEqual({
      platforms: [],
      accountId: null,
      sort: { by: 'date', direction: 'desc' },
      page: 1,
    });
  });

  it('drops an account id that is not a UUID and a page that is not a positive integer', () => {
    const params = parsePostsParams({ accountId: '1; drop table', page: '2.5' });
    expect(params.accountId).toBeNull();
    expect(params.page).toBe(1);
  });
});
