import { describe, expect, it, vi } from 'vitest';

import { tiktokProvider } from '.';
import errors from './__fixtures__/errors.json';
import {
  callsTo,
  failure,
  OPEN_ID,
  reply,
  setupFakeTikTok,
  TOKENS,
  userStats,
  videos1,
} from './test-helpers';

vi.mock('@/shared/config/env', async () => {
  const { env } = await import('./test-helpers');
  return { getEnv: () => env.current };
});

function dailyMetrics(from = '2026-03-14', to = '2026-03-20') {
  return tiktokProvider.fetchDailyMetrics(TOKENS, OPEN_ID, from, to);
}

function recentPosts(since = '2026-03-01T00:00:00Z') {
  return tiktokProvider.fetchRecentPosts(TOKENS, OPEN_ID, new Date(since));
}

setupFakeTikTok();

describe('fetchDailyMetrics', () => {
  it('dates the current follower count on `to` without inventing past days', async () => {
    reply('user/info', { body: userStats });
    expect(await dailyMetrics()).toEqual([{ date: '2026-03-20', followers: 15420 }]);
    const call = callsTo('user/info')[0];
    expect(call?.url.searchParams.get('fields')).toBe('follower_count');
    expect(call?.init.method).toBe('GET');
  });

  it.each([{}, { follower_count: null }])('returns an empty list for %j', async (user) => {
    reply('user/info', { body: { data: { user }, error: { code: 'ok', message: '' } } });
    expect(await dailyMetrics()).toEqual([]);
  });
});

describe('fetchRecentPosts', () => {
  it('pages videos with cursor until reaching older entries and leaves impressions undefined', async () => {
    const posts = await recentPosts();
    expect(posts).toEqual([
      {
        externalId: '7000000000000000001',
        publishedAt: new Date('2026-03-20T08:00:00.000Z'),
        caption: 'Descripción del vídeo 1',
        permalink: 'https://www.tiktok.com/@canal_de_prueba/video/7000000000000000001',
        mediaType: 'video',
        thumbnailUrl: 'https://example.com/cover-1.jpg',
        metrics: { views: 4200, likes: 320, comments: 0, shares: 15 },
      },
      {
        externalId: '7000000000000000002',
        publishedAt: new Date('2026-03-10T08:00:00.000Z'),
        caption: 'Solo título 2',
        permalink: 'https://www.tiktok.com/video/7000000000000000002',
        mediaType: 'video',
        thumbnailUrl: undefined,
        metrics: { views: 850, likes: undefined, comments: undefined, shares: undefined },
      },
    ]);
    expect(posts[0]?.metrics.impressions).toBeUndefined();

    const requests = callsTo('video/list');
    expect(requests).toHaveLength(2);
    expect(requests[0]?.init.method).toBe('POST');
    expect(JSON.parse(requests[0]?.init.body as string)).toEqual({ max_count: 20 });
    expect(JSON.parse(requests[1]?.init.body as string)).toEqual({
      max_count: 20,
      cursor: 1773129600000,
    });
  });

  it('handles an empty video list', async () => {
    reply('video/list', {
      body: { data: { has_more: false }, error: { code: 'ok', message: '' } },
    });
    expect(await recentPosts()).toEqual([]);
  });

  it('reads null texts and counts as absent, never as 0', async () => {
    const video = {
      id: '7000000000000000004',
      create_time: 1773993600,
      cover_image_url: null,
      share_url: null,
      video_description: null,
      title: null,
      like_count: null,
      comment_count: null,
      share_count: null,
      view_count: null,
    };
    reply('video/list', { body: { data: { videos: [video], cursor: null, has_more: null } } });
    expect(await recentPosts()).toEqual([
      {
        externalId: '7000000000000000004',
        publishedAt: new Date('2026-03-20T08:00:00.000Z'),
        caption: undefined,
        permalink: 'https://www.tiktok.com/video/7000000000000000004',
        mediaType: 'video',
        thumbnailUrl: undefined,
        metrics: { views: undefined, likes: undefined, comments: undefined, shares: undefined },
      },
    ]);
  });

  it('omits videos without id or date and keeps the others', async () => {
    const [video] = videos1.data.videos;
    const videos = [
      { create_time: 1773993600 },
      { id: '', create_time: 1773993600 },
      { id: null, create_time: 1773993600 },
      { id: '7000000000000000005' },
      { id: '7000000000000000006', create_time: null },
      video,
    ];
    reply('video/list', { body: { data: { videos, has_more: false } } });
    expect((await recentPosts()).map((post) => post.externalId)).toEqual(['7000000000000000001']);
  });

  it('stops at 25 pages when cursor keeps advancing', async () => {
    let cursor = 1_800_000_000_000;
    let requests = 0;
    vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
      cursor -= 1000;
      requests += 1;
      const body = {
        ...videos1,
        data: { ...videos1.data, cursor, has_more: true },
      };
      expect(new URL(input).pathname).toBe('/v2/video/list/');
      expect(init.method).toBe('POST');
      return new Response(JSON.stringify(body), { status: 200 });
    });
    const posts = await recentPosts();
    expect(posts).toHaveLength(2);
    expect(requests).toBe(25);
  });

  it('stops cleanly when the returned cursor does not advance', async () => {
    reply('video/list', { body: videos1 });
    await recentPosts();
    expect(callsTo('video/list')).toHaveLength(2);
  });
});

describe('API errors', () => {
  it.each([
    ['accessTokenInvalid', 200, 'auth', 'HTTP 200 code:access_token_invalid'],
    ['accessTokenInvalid', 401, 'auth', 'HTTP 401 code:access_token_invalid'],
    ['scopeNotAuthorized', 200, 'auth', 'HTTP 200 code:scope_not_authorized'],
    ['scopePermissionMissed', 400, 'permanent', 'HTTP 400 code:scope_permission_missed'],
    ['rateLimitExceeded', 200, 'rate_limited', 'HTTP 200 code:rate_limit_exceeded'],
    ['rateLimitExceeded', 429, 'rate_limited', 'HTTP 429 code:rate_limit_exceeded'],
    ['invalidParams', 400, 'permanent', 'HTTP 400 code:invalid_params'],
    ['internalError', 200, 'temporary', 'HTTP 200 code:internal_error'],
    ['unknownBodyError', 200, 'permanent', 'HTTP 200'],
  ] as const)('maps %s (HTTP %i) to %s', async (name, status, kind, message) => {
    reply('user/info', { status, body: errors[name] });
    const error = await failure(dailyMetrics());
    expect(error).toMatchObject({ kind, status, message });
    expect(error.message).not.toContain('act.secret');
    expect(error.cause).toBeUndefined();
  });

  it.each([
    [403, 'an HTML page', '<html>fixture-access</html>', 'permanent'],
    [403, 'an unlisted code', errors.unknownBodyError, 'permanent'],
    [401, 'an HTML page', '<html>fixture-access</html>', 'auth'],
  ] as const)('maps HTTP %i with %s to its kind', async (status, _name, body, kind) => {
    reply('user/info', { status, body });
    expect(await failure(dailyMetrics())).toMatchObject({
      kind,
      status,
      message: `HTTP ${status}`,
    });
  });

  it.each([
    ['not JSON', '<html>fixture-access</html>', 'temporary'],
    ['missing data object', { error: { code: 'ok', message: '' } }, 'permanent'],
  ])('rejects a response with %s without quoting it', async (_name, body, kind) => {
    reply('video/list', { body });
    const error = await failure(recentPosts());
    expect(error.kind).toBe(kind);
    expect(error.message).toBe('Unexpected response from TikTok');
    expect(error.cause).toBeUndefined();
  });
});
