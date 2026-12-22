import { describe, expect, it, vi } from 'vitest';

import { linkedinProvider } from '.';
import errors from './__fixtures__/errors.json';
import posts1 from './__fixtures__/posts-page-1.json';
import shareStatistics from './__fixtures__/share-statistics.json';
import { plainText } from './posts';
import {
  calls,
  callsTo,
  failure,
  ORGANIZATION_ID,
  reply,
  setupFakeLinkedIn,
  TOKENS,
} from './test-helpers';

vi.mock('@/shared/config/env', async () => {
  const { env } = await import('./test-helpers');
  return { getEnv: () => env.current };
});

function dailyMetrics(from = '2026-03-14', to = '2026-03-20', id = ORGANIZATION_ID) {
  return linkedinProvider.fetchDailyMetrics(TOKENS, id, from, to);
}

function recentPosts(since = '2026-03-01T00:00:00Z') {
  return linkedinProvider.fetchRecentPosts(TOKENS, ORGANIZATION_ID, new Date(since));
}

setupFakeLinkedIn();

describe('fetchDailyMetrics', () => {
  it('returns daily content and page statistics with the follower total on the last day', async () => {
    expect(await dailyMetrics()).toEqual([
      {
        date: '2026-03-15',
        impressions: 331,
        reach: 203,
        engagements: 10,
        profileViews: 12,
      },
      { date: '2026-03-16', impressions: 0, reach: undefined, engagements: 0 },
      { date: '2026-03-18', profileViews: 7 },
      { date: '2026-03-20', followers: 2191 },
    ]);
  });

  it('asks for the days of the range in the way each endpoint defines them', async () => {
    await dailyMetrics();
    const urn = 'urn%3Ali%3Aorganization%3A1001';
    expect(callsTo('shares')[0]?.url.search).toBe(
      `?q=organizationalEntity&organizationalEntity=${urn}&timeIntervals=(timeRange:(start:1773446400000,end:1774051200000),timeGranularityType:DAY)`,
    );
    expect(callsTo('pages')[0]?.url.search).toBe(
      `?q=organization&organization=${urn}&timeIntervals=(timeRange:(start:1773360000000,end:1774051199999),timeGranularityType:DAY)`,
    );
    const [followers] = callsTo('networkSizes');
    expect(followers?.url.pathname).toBe(`/rest/networkSizes/${urn}`);
    expect(followers?.url.searchParams.get('edgeType')).toBe('COMPANY_FOLLOWED_BY_MEMBER');
  });

  it('leaves out what LinkedIn does not return instead of writing 0', async () => {
    reply('shares', { body: { elements: [] } });
    reply('pages', { body: {} });
    reply('networkSizes', { body: {} });
    expect(await dailyMetrics()).toEqual([]);
  });

  it('leaves engagements out when one of its parts is missing', async () => {
    const element = {
      timeRange: { start: 1773532800000 },
      totalShareStatistics: { impressionCount: 4, likeCount: 1 },
    };
    reply('shares', { body: { ...shareStatistics, elements: [element] } });
    expect((await dailyMetrics())[0]).toMatchObject({ impressions: 4, engagements: undefined });
  });

  it('keeps the other metrics when the page statistics fail for good', async () => {
    reply('pages', { status: 403, body: errors.forbidden });
    const days = await dailyMetrics();
    expect(days.map((day) => day.date)).toEqual(['2026-03-15', '2026-03-16', '2026-03-20']);
    expect(days[0]).toMatchObject({ impressions: 331, reach: 203, engagements: 10 });
    expect(days.every((day) => day.profileViews === undefined)).toBe(true);
    expect(days[2]).toEqual({ date: '2026-03-20', followers: 2191 });
  });

  it('keeps the other metrics when the follower total fails for good', async () => {
    reply('networkSizes', { status: 403, body: errors.forbidden });
    const days = await dailyMetrics();
    expect(days.map((day) => day.date)).toEqual(['2026-03-15', '2026-03-16', '2026-03-18']);
    expect(days[0]).toMatchObject({ impressions: 331, profileViews: 12 });
    expect(days.every((day) => day.followers === undefined)).toBe(true);
  });

  it('rejects an organization id that is not a number', async () => {
    expect(await failure(dailyMetrics('2026-03-14', '2026-03-20', '1&x=2'))).toMatchObject({
      kind: 'permanent',
      message: 'Invalid LinkedIn organization id',
    });
    expect(calls).toHaveLength(0);
  });
});

describe('fetchRecentPosts', () => {
  it('pages the posts and maps the published ones with their statistics', async () => {
    const posts = await recentPosts();
    expect(posts).toEqual([
      {
        externalId: 'urn:li:share:7001',
        publishedAt: new Date('2026-03-20T10:00:00Z'),
        caption: 'Publicación con imagen @Empresa de prueba #Prueba * (uno)',
        permalink: 'https://www.linkedin.com/feed/update/urn:li:share:7001/',
        mediaType: 'image',
        metrics: { impressions: 5287, reach: 4100, likes: 14, comments: 24, shares: 5 },
      },
      {
        externalId: 'urn:li:ugcPost:7002',
        publishedAt: new Date('2026-03-19T10:00:00Z'),
        caption: 'Vídeo de prueba',
        permalink: 'https://www.linkedin.com/feed/update/urn:li:ugcPost:7002/',
        mediaType: 'video',
        metrics: { impressions: 5, reach: undefined, likes: -1, comments: 0, shares: 0 },
      },
      {
        externalId: 'urn:li:share:7005',
        publishedAt: new Date('2026-03-13T11:06:40Z'),
        caption: undefined,
        permalink: 'https://www.linkedin.com/feed/update/urn:li:share:7005/',
        mediaType: 'carousel',
        metrics: { impressions: 0, reach: 0, likes: 0, comments: 0, shares: 0 },
      },
      {
        externalId: 'urn:li:share:7006',
        publishedAt: new Date('2026-03-12T07:20:00Z'),
        caption: 'Documento',
        permalink: 'https://www.linkedin.com/feed/update/urn:li:share:7006/',
        mediaType: 'text',
        metrics: { impressions: 0, reach: 0, likes: 0, comments: 0, shares: 0 },
      },
    ]);
    expect(callsTo('posts').map((call) => call.url.searchParams.get('start'))).toEqual([
      '0',
      '100',
    ]);
    expect(callsTo('posts')[0]?.url.searchParams.get('sortBy')).toBe('CREATED');
    expect(callsTo('postStats').map((call) => call.url.search)).toEqual([
      '?q=organizationalEntity&organizationalEntity=urn%3Ali%3Aorganization%3A1001&shares=List(urn%3Ali%3Ashare%3A7001,urn%3Ali%3Ashare%3A7005,urn%3Ali%3Ashare%3A7006)',
      '?q=organizationalEntity&organizationalEntity=urn%3Ali%3Aorganization%3A1001&ugcPosts=List(urn%3Ali%3AugcPost%3A7002)',
    ]);
  });

  it('asks for the statistics of more than 20 posts in several requests', async () => {
    const elements = Array.from({ length: 21 }, (_, i) => ({
      id: `urn:li:share:${8000 + i}`,
      lifecycleState: 'PUBLISHED',
      publishedAt: 1774000800000,
    }));
    reply('posts', { body: { elements } });
    reply('postStats', { body: { elements: [] } });
    expect(await recentPosts()).toHaveLength(21);
    expect(callsTo('postStats')).toHaveLength(2);
  });

  it('keeps the posts of a batch whose statistics fail for good, without inventing 0', async () => {
    const elements = Array.from({ length: 21 }, (_, i) => ({
      id: `urn:li:share:${8000 + i}`,
      lifecycleState: 'PUBLISHED',
      publishedAt: 1774000800000,
    }));
    reply('posts', { body: { elements } });
    reply('postStats', { status: 403, body: errors.forbidden }, { body: { elements: [] } });
    const posts = await recentPosts();
    expect(posts).toHaveLength(21);
    expect(posts.slice(0, 20).every((post) => Object.keys(post.metrics).length === 0)).toBe(true);
    expect(posts[20]?.metrics).toMatchObject({ impressions: 0, likes: 0 });
  });

  it('stops at 5 pages', async () => {
    reply('posts', { body: posts1 });
    await recentPosts();
    expect(callsTo('posts')).toHaveLength(5);
  });

  it('returns nothing and asks for no statistics when there are no posts', async () => {
    reply('posts', { body: { elements: [] } });
    expect(await recentPosts()).toEqual([]);
    expect(callsTo('postStats')).toHaveLength(0);
  });

  it('maps a sponsored carousel and a post with an unknown id', async () => {
    const elements = [
      {
        id: 'urn:li:share:7100',
        lifecycleState: 'PUBLISHED',
        publishedAt: 1774000800000,
        content: { carousel: {} },
      },
      { id: 'urn:li:activity:7101', lifecycleState: 'PUBLISHED', publishedAt: 1774000800000 },
    ];
    reply('posts', { body: { elements } });
    reply('postStats', { body: { elements: [] } });
    const posts = await recentPosts();
    expect(posts.map((post) => [post.mediaType, post.metrics])).toEqual([
      ['carousel', { impressions: 0, reach: 0, likes: 0, comments: 0, shares: 0 }],
      ['text', {}],
    ]);
  });

  it('reads the little text format', () => {
    expect(plainText('{hashtag|＃|Full} \\#tag')).toBe('＃Full #tag');
  });

  it('skips a published post that has no date', async () => {
    reply('posts', {
      body: { elements: [{ id: 'urn:li:share:7200', lifecycleState: 'PUBLISHED' }] },
    });
    expect(await recentPosts()).toEqual([]);
  });
});

describe('API errors', () => {
  it.each([
    ['unauthorized', 401, 'auth', 'HTTP 401 serviceErrorCode:65600 status:401'],
    ['forbidden', 403, 'permanent', 'HTTP 403 status:403 code:ACCESS_DENIED'],
    ['rateLimit', 429, 'rate_limited', 'HTTP 429 status:429 code:TOO_MANY_REQUESTS'],
    ['deprecatedVersion', 426, 'permanent', 'HTTP 426 status:426 code:NONEXISTENT_VERSION'],
    ['missingVersion', 400, 'permanent', 'HTTP 400 status:400 code:VERSION_MISSING'],
    ['notFound', 404, 'permanent', 'HTTP 404 status:404 code:NOT_FOUND'],
    ['serverError', 500, 'temporary', 'HTTP 500 status:500 code:INTERNAL_SERVER_ERROR'],
  ] as const)('maps %s (%i) to %s', async (name, status, kind, message) => {
    for (const [route, action] of [
      ['shares', dailyMetrics],
      ['pages', dailyMetrics],
      ['networkSizes', dailyMetrics],
      ['posts', recentPosts],
      ['postStats', recentPosts],
    ] as const) {
      // Optional data: a permanent failure leaves it out, see the tests of each function.
      if (kind === 'permanent' && ['pages', 'networkSizes', 'postStats'].includes(route)) {
        continue;
      }
      reply(route, { status, body: errors[name], headers: { 'retry-after': '0' } });
      const error = await failure(action());
      expect(error, route).toMatchObject({ kind, status, message });
      expect(error.message).not.toContain('fixture-access');
      reply(route);
    }
  });

  it('maps 401 and 429 while connecting', async () => {
    reply('acls', { status: 401, body: errors.unauthorized });
    const connect = linkedinProvider.exchangeCode({
      code: 'fixture-code',
      redirectUri: 'http://localhost:3000/api/connect/linkedin/callback',
      codeVerifier: 'v',
    });
    expect(await failure(connect)).toMatchObject({ kind: 'auth', status: 401 });
    reply('acls', { body: { elements: [{ organization: 'urn:li:organization:1001' }] } });
    reply('organization', {
      status: 429,
      body: errors.rateLimit,
      headers: { 'retry-after': '0' },
    });
    const again = linkedinProvider.exchangeCode({
      code: 'fixture-code',
      redirectUri: 'http://localhost:3000/api/connect/linkedin/callback',
      codeVerifier: 'v',
    });
    expect(await failure(again)).toMatchObject({ kind: 'rate_limited', status: 429 });
  });

  it.each([
    ['not JSON', 'fixture-access <html>', 'temporary'],
    ['another shape', { elements: [{ timeRange: 'fixture-access' }] }, 'permanent'],
  ])('rejects a body with %s without quoting it', async (_name, body, kind) => {
    reply('shares', { body });
    const error = await failure(dailyMetrics());
    expect(error.kind).toBe(kind);
    expect(error.message).toBe('Unexpected response from LinkedIn');
    expect(error.cause).toBeUndefined();
  });

  it('rejects a token answer that is not JSON', async () => {
    reply('token', { body: 'fixture-access' });
    const error = await failure(linkedinProvider.refreshTokens(TOKENS));
    expect(error).toMatchObject({
      kind: 'temporary',
      message: 'Unexpected response from LinkedIn',
    });
  });
});
