import { describe, expect, it, vi } from 'vitest';

import { youtubeProvider } from '.';
import analytics from './__fixtures__/analytics.json';
import channel from './__fixtures__/channel.json';
import errors from './__fixtures__/errors.json';
import uploads1 from './__fixtures__/uploads-page-1.json';
import {
  callsTo,
  calls,
  CHANNEL_ID,
  failure,
  reply,
  TOKENS,
  setupFakeGoogle,
} from './test-helpers';

vi.mock('@/shared/config/env', async () => {
  const { env } = await import('./test-helpers');
  return { getEnv: () => env.current };
});

function dailyMetrics(from = '2026-03-14', to = '2026-03-20') {
  return youtubeProvider.fetchDailyMetrics(TOKENS, CHANNEL_ID, from, to);
}

function recentPosts(since = '2026-03-01T00:00:00Z') {
  return youtubeProvider.fetchRecentPosts(TOKENS, CHANNEL_ID, new Date(since));
}

setupFakeGoogle();

describe('fetchDailyMetrics', () => {
  it('returns the reported days and puts the subscriber count only on today', async () => {
    expect(await dailyMetrics()).toEqual([
      { date: '2026-03-16', engagements: 24 },
      { date: '2026-03-17', engagements: 0 },
      { date: '2026-03-20', followers: 12300 },
    ]);
    expect(Object.fromEntries(callsTo('reports')[0]?.url.searchParams ?? [])).toEqual({
      ids: `channel==${CHANNEL_ID}`,
      startDate: '2026-03-14',
      endDate: '2026-03-20',
      dimensions: 'day',
      metrics: 'likes,comments,shares',
    });
  });

  it('does not invent days when Analytics has no rows yet', async () => {
    reply('reports', { body: { ...analytics, rows: undefined } });
    expect(await dailyMetrics()).toEqual([{ date: '2026-03-20', followers: 12300 }]);
  });

  it('does not date the current count in a past range', async () => {
    const rows = await dailyMetrics('2026-03-10', '2026-03-17');
    expect(rows.map((row) => row.date)).toEqual(['2026-03-16', '2026-03-17']);
  });

  it('omits followers when the count is not returned', async () => {
    const statistics = { hiddenSubscriberCount: true };
    reply('channels', { body: { items: [{ id: CHANNEL_ID, statistics }] } });
    expect((await dailyMetrics()).every((row) => row.followers === undefined)).toBe(true);
  });

  it('fails when the channel no longer exists', async () => {
    reply('channels', { body: { items: [] } });
    expect(await failure(dailyMetrics())).toMatchObject({
      kind: 'permanent',
      message: 'YouTube channel not found',
    });
  });
});

describe('fetchRecentPosts', () => {
  it('pages the uploads until `since` and maps the published videos', async () => {
    const posts = await recentPosts();
    expect(posts.slice(0, 2)).toEqual([
      {
        externalId: 'video-0001',
        publishedAt: new Date('2026-03-20T10:00:00Z'),
        caption: 'Vídeo con estadísticas',
        permalink: 'https://www.youtube.com/watch?v=video-0001',
        mediaType: 'video',
        thumbnailUrl: 'https://example.com/v1-320.jpg',
        metrics: { views: 1500, likes: 120, comments: 0 },
      },
      {
        externalId: 'video-0002',
        publishedAt: new Date('2026-03-10T10:00:00Z'),
        caption: 'Vídeo con estadísticas ocultas',
        permalink: 'https://www.youtube.com/watch?v=video-0002',
        mediaType: 'video',
        thumbnailUrl: undefined,
        metrics: { views: 30, likes: undefined, comments: undefined },
      },
    ]);
    const ids = new Set(posts.map((post) => post.externalId));
    expect(ids).toEqual(new Set(['video-0001', 'video-0002']));
    expect(callsTo('playlistItems').map((call) => call.url.searchParams.get('pageToken'))).toEqual([
      null,
      'PAGE2',
      'PAGE3',
    ]);
    expect(callsTo('videos').map((call) => call.url.searchParams.get('id'))).toEqual([
      'video-0001,video-0002',
      'video-0003',
    ]);
  });

  it('costs 3 units when one page is enough', async () => {
    reply('playlistItems', { body: { ...uploads1, nextPageToken: undefined } });
    await recentPosts();
    expect(calls.map((call) => call.route)).toEqual(['channels', 'playlistItems', 'videos']);
  });

  it('stops at 10 pages', async () => {
    reply('playlistItems', { body: uploads1 });
    await recentPosts();
    expect(callsTo('playlistItems')).toHaveLength(10);
  });

  it('returns nothing for a channel without uploads', async () => {
    reply('playlistItems', { status: 404, body: errors.playlistNotFound });
    expect(await recentPosts()).toEqual([]);
    reply('channels', { body: { items: [{ id: CHANNEL_ID }] } });
    expect(await recentPosts()).toEqual([]);
  });
});

describe('API errors', () => {
  it.each([
    ['quotaExceeded', 403, 'rate_limited', 'HTTP 403 code:403 reason:quotaExceeded'],
    ['rateLimitExceeded', 403, 'rate_limited', 'HTTP 403 code:403 reason:rateLimitExceeded'],
    [
      'apiDisabled',
      403,
      'permanent',
      'HTTP 403 code:403 reason:accessNotConfigured status:PERMISSION_DENIED reason:SERVICE_DISABLED',
    ],
    [
      'missingScope',
      403,
      'auth',
      'HTTP 403 code:403 reason:insufficientPermissions status:PERMISSION_DENIED reason:ACCESS_TOKEN_SCOPE_INSUFFICIENT',
    ],
    ['forbidden', 403, 'auth', 'HTTP 403 code:403 reason:forbidden'],
    ['channelSuspended', 403, 'permanent', 'HTTP 403 code:403 reason:channelSuspended'],
    ['unknown', 403, 'permanent', 'HTTP 403 code:403'],
    ['expiredToken', 401, 'auth', 'HTTP 401 code:401 reason:authError status:UNAUTHENTICATED'],
  ] as const)('maps %s (%i) to %s', async (name, status, kind, message) => {
    for (const [route, action] of [
      ['channels', recentPosts],
      ['playlistItems', recentPosts],
      ['videos', recentPosts],
      ['reports', dailyMetrics],
    ] as const) {
      reply('channels', { body: channel });
      reply('playlistItems', { body: uploads1 });
      reply(route, { status, body: errors[name] });
      expect(await failure(action())).toMatchObject({ kind, status, message });
    }
  });

  it.each([
    ['not JSON', 'fixture-access <html>', 'temporary'],
    ['another shape', { items: [{ contentDetails: 'fixture-access' }] }, 'permanent'],
  ])('rejects a body with %s without quoting it', async (_name, body, kind) => {
    reply('channels', { body });
    const error = await failure(recentPosts());
    expect(error.kind).toBe(kind);
    expect(error.message).toBe('Unexpected response from Google');
    expect(error.cause).toBeUndefined();
  });
});
