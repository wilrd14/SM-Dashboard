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

function reportDays(...days: string[]) {
  reply('reports', { body: { ...analytics, rows: days.map((day) => [day, 1, 300, 20, 3]) } });
}

function createdAt(publishedAt: string | undefined) {
  const items = channel.items.map((item) => ({
    ...item,
    snippet: { ...item.snippet, publishedAt },
  }));
  reply('channels', { body: { items } });
}

const reported = (date: string) => ({ date, impressions: 300, engagements: 24 });
const empty = (date: string) => ({ date, impressions: 0, engagements: 0 });

setupFakeGoogle();

describe('fetchDailyMetrics', () => {
  it('returns the reported days and puts the subscriber count only on the last one', async () => {
    expect(await dailyMetrics('2026-03-16')).toEqual([
      { date: '2026-03-16', impressions: 300, engagements: 24 },
      { date: '2026-03-17', impressions: 0, engagements: 0 },
      { date: '2026-03-20', followers: 12300 },
    ]);
    expect(Object.fromEntries(callsTo('reports')[0]?.url.searchParams ?? [])).toEqual({
      ids: `channel==${CHANNEL_ID}`,
      startDate: '2026-03-16',
      endDate: '2026-03-20',
      dimensions: 'day',
      metrics: 'views,likes,comments,shares',
    });
    expect(callsTo('channels').map((call) => call.url.searchParams.get('part'))).toEqual([
      'snippet,statistics',
    ]);
  });

  it('stores as 0 the days without a row between two reported ones, in any row order', async () => {
    reportDays('2026-03-18', '2026-03-14', '2026-03-16');
    expect(await dailyMetrics()).toEqual([
      reported('2026-03-14'),
      empty('2026-03-15'),
      reported('2026-03-16'),
      empty('2026-03-17'),
      reported('2026-03-18'),
      { date: '2026-03-20', followers: 12300 },
    ]);
  });

  it('stores as 0 the days without a row at the start of the range', async () => {
    reportDays('2026-03-16');
    expect((await dailyMetrics()).slice(0, -1)).toEqual([
      empty('2026-03-14'),
      empty('2026-03-15'),
      reported('2026-03-16'),
    ]);
  });

  it.each([
    // Pacific Time is UTC-7 in March and UTC-8 in January.
    ['2026-03-16T06:59:59Z', '2026-03-14', '2026-03-17', ['2026-03-15', '2026-03-16']],
    ['2026-03-16T07:00:00Z', '2026-03-14', '2026-03-17', ['2026-03-16']],
    ['2026-01-16T07:59:59Z', '2026-01-14', '2026-01-17', ['2026-01-15', '2026-01-16']],
    ['2026-01-16T08:00:00Z', '2026-01-14', '2026-01-17', ['2026-01-16']],
  ])('starts on the Pacific day of a channel created at %s', async (created, from, last, days) => {
    createdAt(created);
    reportDays(last);
    const to = last.replace('-17', '-20');
    expect((await dailyMetrics(from, to)).slice(0, -1)).toEqual([
      ...days.map(empty),
      reported(last),
    ]);
  });

  it('starts at the first reported day when the creation date is missing', async () => {
    createdAt(undefined);
    reportDays('2026-03-16', '2026-03-18');
    expect((await dailyMetrics()).slice(0, -1)).toEqual([
      reported('2026-03-16'),
      empty('2026-03-17'),
      reported('2026-03-18'),
    ]);
  });

  it('does not invent days when Analytics has no rows yet', async () => {
    reply('reports', { body: { ...analytics, rows: undefined } });
    expect(await dailyMetrics()).toEqual([{ date: '2026-03-20', followers: 12300 }]);
  });

  it('dates the subscriber count on the day the sync started, even past midnight', async () => {
    vi.setSystemTime(new Date('2026-03-21T00:01:00Z'));
    expect((await dailyMetrics()).at(-1)).toEqual({ date: '2026-03-20', followers: 12300 });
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
        metrics: { impressions: 1500, views: 1500, likes: 120, comments: 0 },
      },
      {
        externalId: 'video-0002',
        publishedAt: new Date('2026-03-10T10:00:00Z'),
        caption: 'Vídeo con estadísticas ocultas',
        permalink: 'https://www.youtube.com/watch?v=video-0002',
        mediaType: 'video',
        thumbnailUrl: undefined,
        metrics: { impressions: 30, views: 30, likes: undefined, comments: undefined },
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
    ['quotaExceeded', 'rate_limited'],
    ['rateLimitExceeded', 'rate_limited'],
    ['userRateLimitExceeded', 'rate_limited'],
    ['dailyLimitExceeded', 'rate_limited'],
    ['dailyLimitExceededUnreg', 'rate_limited'],
    ['concurrentLimitExceeded', 'rate_limited'],
    ['limitExceeded', 'rate_limited'],
    ['servingLimitExceeded', 'rate_limited'],
    ['variableTermLimitExceeded', 'rate_limited'],
    ['RATE_LIMIT_EXCEEDED', 'rate_limited'],
    ['accessNotConfigured', 'permanent'],
    ['SERVICE_DISABLED', 'permanent'],
    ['CONSUMER_SUSPENDED', 'permanent'],
    ['CONSUMER_INVALID', 'permanent'],
    ['BILLING_DISABLED', 'permanent'],
    ['GCP_SUSPENDED', 'permanent'],
    ['USER_PROJECT_DENIED', 'permanent'],
  ])('does not ask to reconnect for forbidden with %s', async (reason, kind) => {
    const error = { ...errors.forbidden.error, status: 'PERMISSION_DENIED', details: [{ reason }] };
    reply('reports', { status: 403, body: { error } });
    expect(await failure(dailyMetrics())).toMatchObject({
      kind,
      message: `HTTP 403 code:403 reason:forbidden status:PERMISSION_DENIED reason:${reason}`,
    });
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
