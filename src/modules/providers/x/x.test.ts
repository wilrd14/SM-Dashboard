import { describe, expect, it, vi } from 'vitest';

import { xProvider } from '.';
import errors from './__fixtures__/errors.json';
import { callsTo, failure, me, posts1, reply, setupFakeX, TOKENS } from './test-helpers';

vi.mock('@/shared/config/env', async () => {
  const { env } = await import('./test-helpers');
  return { getEnv: () => env.current };
});

const USER_ID = me.data.id;

function dailyMetrics() {
  return xProvider.fetchDailyMetrics(TOKENS, USER_ID, '2026-03-14', '2026-03-20');
}

function recentPosts() {
  return xProvider.fetchRecentPosts(TOKENS, USER_ID, new Date('2026-02-18T12:00:00Z'));
}

/** A page with `count` text posts numbered from `first`. */
function page(first: number, count: number, nextToken?: string) {
  const data = Array.from({ length: count }, (_, index) => ({
    id: String(first + index),
    text: 'Texto',
    created_at: '2026-03-10T10:00:00.000Z',
  }));
  return { body: { data, meta: { result_count: count, next_token: nextToken } } };
}

function pageSizes() {
  return callsTo('posts').map(({ url }) => url.searchParams.get('max_results'));
}

setupFakeX();

describe('provider', () => {
  it('declares only the daily metric X gives and one sync a day', () => {
    expect(xProvider.capabilities.metrics).toEqual({
      followers: true,
      impressions: false,
      reach: false,
      engagements: false,
      profileViews: false,
    });
    expect(xProvider.minSyncIntervalMs).toBe(82_800_000);
  });

  it('reads the profile when connecting', async () => {
    const accounts = await xProvider.exchangeCode({
      code: 'fixture-code',
      redirectUri: 'http://localhost:3000/api/connect/x/callback',
      codeVerifier: 'v'.repeat(43),
    });
    expect(accounts).toEqual([
      {
        tokens: expect.objectContaining({ accessToken: 'fixture-access' }),
        profile: {
          externalId: USER_ID,
          handle: 'cuenta_prueba',
          displayName: 'Cuenta de prueba',
          avatarUrl: 'https://example.com/avatar_normal.jpg',
          profileUrl: 'https://x.com/cuenta_prueba',
        },
      },
    ]);
  });
});

describe('fetchDailyMetrics', () => {
  it('dates the current followers on `to` with a single read', async () => {
    expect(await dailyMetrics()).toEqual([{ date: '2026-03-20', followers: 1523 }]);
    expect(callsTo('me')).toHaveLength(1);
    const [request] = callsTo('me');
    expect(Object.fromEntries(request?.url.searchParams ?? [])).toEqual({
      'user.fields': 'public_metrics,profile_image_url',
    });
    expect(request?.init.headers).toEqual({ authorization: 'Bearer fixture-access' });
  });

  it('keeps a real 0 but gives no row without the total', async () => {
    reply('me', { body: { data: { ...me.data, public_metrics: { followers_count: 0 } } } });
    expect(await dailyMetrics()).toEqual([{ date: '2026-03-20', followers: 0 }]);
    reply('me', { body: { data: { ...me.data, public_metrics: undefined } } });
    expect(await dailyMetrics()).toEqual([]);
  });
});

describe('fetchRecentPosts', () => {
  it('reads every page with its metrics, media types and thumbnails', async () => {
    const absent = {
      impressions: undefined,
      likes: undefined,
      comments: undefined,
      shares: undefined,
      saves: undefined,
    };
    const posts = await recentPosts();
    expect(posts[0]).toEqual({
      externalId: '1900000000000000005',
      publishedAt: new Date('2026-03-19T10:00:00Z'),
      caption: 'Solo texto',
      permalink: 'https://x.com/i/web/status/1900000000000000005',
      mediaType: 'text',
      thumbnailUrl: undefined,
      metrics: { impressions: 1200, likes: 25, comments: 0, shares: 5, saves: 3 },
    });
    expect(posts[1]?.metrics).toEqual({
      impressions: 480,
      likes: 9,
      comments: 1,
      shares: 2,
      saves: 0,
    });
    expect(posts[2]?.metrics).toEqual(absent);
    expect(posts.map((post) => [post.mediaType, post.thumbnailUrl])).toEqual([
      ['text', undefined],
      ['image', 'https://example.com/photo-1.jpg'],
      ['video', 'https://example.com/video-2.jpg'],
      ['video', 'https://example.com/gif-3.jpg'],
      ['carousel', 'https://example.com/photo-4.jpg'],
    ]);
  });

  it('asks only for what is needed and follows the next page', async () => {
    await recentPosts();
    const params = {
      max_results: '50',
      start_time: '2026-02-18T12:00:00.000Z',
      exclude: 'replies,retweets',
      'post.fields': 'attachments,created_at,note_post,public_metrics',
      expansions: 'attachments.media_keys',
      'media.fields': 'type,url,preview_image_url',
    };
    expect(callsTo('posts').map(({ url }) => Object.fromEntries(url.searchParams))).toEqual([
      params,
      { ...params, max_results: '47', pagination_token: 'fixture-page-2' },
    ]);
  });

  it('stops at 50 posts even if there are more', async () => {
    reply('posts', page(100, 50, 'more'));
    expect(await recentPosts()).toHaveLength(50);
    expect(pageSizes()).toEqual(['50']);
  });

  it('never asks for more than what is left of the 50', async () => {
    reply('posts', page(100, 30, 'a'), page(200, 17, 'b'), page(300, 5, 'c'));
    expect(await recentPosts()).toHaveLength(47);
    // 3 are left, but X returns at least 5 per page.
    expect(pageSizes()).toEqual(['50', '20']);
  });

  it('goes past an empty page but not for ever', async () => {
    reply('posts', page(0, 0, 'a'), page(100, 2));
    expect(await recentPosts()).toHaveLength(2);
    reply('posts', page(0, 0, 'same'));
    expect(await recentPosts()).toEqual([]);
    expect(callsTo('posts')).toHaveLength(2 + 5);
  });

  it('gives an empty list when X sends no `data`', async () => {
    reply('posts', { body: { meta: { result_count: 0 } } });
    expect(await recentPosts()).toEqual([]);
  });

  it('skips malformed posts, keeps the others and counts them all', async () => {
    const [valid] = posts1.data;
    const data = [{ text: 'fixture' }, { ...valid, id: '1', created_at: null }, null, valid];
    reply('posts', { body: { data, meta: { next_token: 'a' } } }, page(100, 1));
    expect((await recentPosts()).map((post) => post.externalId)).toEqual([valid?.id, '100']);
    expect(pageSizes()).toEqual(['50', '46']);
  });

  it('fails when there are posts and none is valid', async () => {
    const invalid = { data: [{ text: 'fixture' }, null], meta: {} };
    reply('posts', { body: invalid });
    expect(await failure(recentPosts())).toMatchObject({
      kind: 'permanent',
      message: 'X returned no valid posts',
    });
    // One valid post on a later page is enough.
    reply('posts', { body: { ...invalid, meta: { next_token: 'a' } } }, page(100, 1));
    expect(await recentPosts()).toHaveLength(1);
  });

  it.each([
    ['Q&amp;A &lt;3 &gt; 2', 'Q&A <3 > 2'],
    ['&amp;lt;', '&lt;'],
    ['&quot; &#39; & <', '&quot; &#39; & <'],
  ])('decodes the text %s once', async (text, caption) => {
    const [valid] = posts1.data;
    const data = [
      { ...valid, text },
      { ...valid, note_post: { text } },
    ];
    reply('posts', { body: { data, meta: {} } });
    expect((await recentPosts()).map((post) => post.caption)).toEqual([caption, caption]);
  });

  it.each([
    ['note_post', { note_post: { text: 'Texto completo' } }, 'Texto completo'],
    ['note_tweet', { note_tweet: { text: 'Texto completo' } }, 'Texto completo'],
    ['neither, because it is not as expected', { note_post: { text: null } }, 'Texto…'],
  ])('takes the text of a long post from %s', async (_name, note, caption) => {
    const [valid] = posts1.data;
    reply('posts', { body: { data: [{ ...valid, text: 'Texto…', ...note }], meta: {} } });
    expect((await recentPosts())[0]?.caption).toBe(caption);
  });

  it('keeps a post whose optional parts are null', async () => {
    const [valid] = posts1.data;
    const data = [{ ...valid, text: null, attachments: null, public_metrics: null }];
    reply('posts', { body: { data, meta: {} } });
    expect(await recentPosts()).toMatchObject([
      { externalId: valid?.id, caption: undefined, mediaType: 'text', metrics: {} },
    ]);
  });

  it('gives no shares when only one of their parts is known', async () => {
    const [valid] = posts1.data;
    const data = [{ ...valid, public_metrics: { quote_count: 3, like_count: null } }];
    reply('posts', { body: { data, meta: {} } });
    expect((await recentPosts())[0]?.metrics).toMatchObject({
      shares: undefined,
      likes: undefined,
    });
  });

  it('shows an attachment without details as an image', async () => {
    reply('posts', { body: { ...posts1, includes: undefined, meta: {} } });
    expect((await recentPosts()).map((post) => [post.mediaType, post.thumbnailUrl])).toEqual([
      ['text', undefined],
      ['image', undefined],
      ['image', undefined],
    ]);
  });
});

describe('API errors', () => {
  const problem = 'type:https://api.x.com/2/problems/';

  it.each([
    ['unauthorized', 401, 'auth', 'HTTP 401 status:401'],
    ['legacyUnauthorized', 401, 'auth', 'HTTP 401 code:89'],
    ['creditsDepleted', 402, 'permanent', `HTTP 402 ${problem}credits-depleted`],
    ['missingScopes', 403, 'auth', `HTTP 403 ${problem}missing-scopes`],
    ['clientForbidden', 403, 'permanent', `HTTP 403 ${problem}client-forbidden`],
  ] as const)('maps %s (HTTP %i) to %s', async (name, status, kind, message) => {
    reply('me', { status, body: errors[name] });
    const error = await failure(dailyMetrics());
    expect(error).toMatchObject({ kind, status, message });
    expect(error.cause).toBeUndefined();
    expect(callsTo('me')).toHaveLength(1);
  });

  it.each([
    [{ 'retry-after': '42', 'x-rate-limit-reset': '1774008900' }, 42],
    // The fake clock is at 1774008000.
    [{ 'x-rate-limit-reset': '1774008900' }, 900],
  ])('gives the wait of a 429 with %j', async (headers, retryAfterSeconds) => {
    reply('posts', { status: 429, body: errors.tooManyRequests, headers });
    expect(await failure(recentPosts())).toMatchObject({ kind: 'rate_limited', retryAfterSeconds });
    expect(callsTo('posts')).toHaveLength(1);
  });

  it('retries a 5xx up to 3 times and ends as temporary', async () => {
    reply('posts', { status: 503, body: '<html>fixture-access</html>' });
    expect(await failure(recentPosts())).toMatchObject({ kind: 'temporary', message: 'HTTP 503' });
    expect(callsTo('posts')).toHaveLength(3);
  });

  it('treats a network failure as temporary', async () => {
    vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('fetch failed')));
    expect(await failure(dailyMetrics())).toMatchObject({ kind: 'temporary' });
  });

  it.each([
    ['is not JSON', '<html>fixture-access</html>', 'temporary'],
    ['only has errors', errors.resourceNotFound, 'permanent'],
  ])('rejects an answer that %s without quoting it', async (_name, body, kind) => {
    reply('posts', { body });
    const error = await failure(recentPosts());
    expect(error).toMatchObject({ kind, message: 'Unexpected response from X' });
    expect(error.cause).toBeUndefined();
  });
});
