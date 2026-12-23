import { describe, expect, it, vi } from 'vitest';

import { logger } from '@/shared/lib/logger';

import { facebookProvider, instagramProvider } from '.';
import instagramMedia from './__fixtures__/ig-media.json';
import instagramPostInsights from './__fixtures__/ig-media-insights.json';
import pagePostInsights from './__fixtures__/fb-post-insights.json';
import pagePosts from './__fixtures__/page-posts.json';
import { callsTo, failure, reply, setupFakeMeta, TOKENS } from './test-helpers';

vi.mock('@/shared/config/env', async () => {
  const { env } = await import('./test-helpers');
  return { getEnv: () => env.current };
});

const SINCE = new Date('2026-03-18T00:00:00Z');

const NETWORKS = [
  {
    platform: 'instagram',
    list: '/media',
    post: instagramMedia.data[0],
    insights: instagramPostInsights,
    views: 71,
    fetchPosts: () => instagramProvider.fetchRecentPosts(TOKENS, 'ig-1', SINCE),
  },
  {
    platform: 'facebook',
    list: '/published_posts',
    post: pagePosts.data[0],
    insights: pagePostInsights,
    views: 18,
    fetchPosts: () => facebookProvider.fetchRecentPosts(TOKENS, 'page-1', SINCE),
  },
];

setupFakeMeta();

describe.each(NETWORKS)('$platform posts', ({ list, post, insights, views, fetchPosts }) => {
  function replyWithPosts(count: number): void {
    const data = Array.from({ length: count }, (_, index) => ({ ...post, id: `post-${index}` }));
    reply(list, { body: { data } });
    reply('/insights', { body: insights });
  }

  it('returns every post of the range, in order and with its insights', async () => {
    replyWithPosts(12);
    const result = await fetchPosts();
    expect(result.map(({ externalId }) => externalId)).toEqual(
      Array.from({ length: 12 }, (_, index) => `post-${index}`),
    );
    expect(result.every(({ metrics }) => metrics.views === views)).toBe(true);
    expect(callsTo('/insights')).toHaveLength(12);
  });

  it('keeps a post whose insights Meta refuses, and all the others', async () => {
    replyWithPosts(7);
    const message = `private text ${TOKENS.accessToken}`;
    reply('/post-3/insights', { status: 400, body: { error: { code: 100, message } } });
    const result = await fetchPosts();
    expect(result).toHaveLength(7);
    expect(result[3]?.metrics.comments).toBe(2);
    expect(result.map(({ metrics }) => metrics.views)).toEqual(
      Array.from({ length: 7 }, (_, index) => (index === 3 ? undefined : views)),
    );
    expect(vi.mocked(logger.warn).mock.calls).toEqual([
      ['Meta post insights left out', { count: 1, reason: 'HTTP 400 code:100' }],
    ]);
  });

  it.each([
    ['auth', { status: 400, body: { error: { code: 190 } } }],
    ['rate_limited', { status: 400, body: { error: { code: 4 } } }],
    ['temporary', { body: '<html>' }],
  ])('passes on a failure of kind %s in the insights of one post', async (kind, answer) => {
    replyWithPosts(7);
    reply('/post-3/insights', answer);
    expect((await failure(fetchPosts())).kind).toBe(kind);
  });

  it('follows `next` without cursors, with its parameters but not its token', async () => {
    const query = 'fields=id&limit=100&until=1773900000&access_token=fixture-secret';
    reply(
      list,
      {
        body: {
          data: [{ ...post, id: 'post-0' }],
          paging: { next: `https://other.test/private?${query}` },
        },
      },
      { body: { data: [{ ...post, id: 'post-1' }], paging: { cursors: { after: 'b' } } } },
    );
    reply('/insights', { body: insights });
    const result = await fetchPosts();
    expect(result.map(({ externalId }) => externalId)).toEqual(['post-0', 'post-1']);
    const [first, second] = callsTo(list);
    expect(callsTo(list)).toHaveLength(2);
    expect(second?.url.origin).toBe('https://graph.facebook.com');
    expect(second?.url.pathname).toBe(first?.url.pathname);
    expect(Object.fromEntries(second?.url.searchParams ?? [])).toEqual({
      fields: 'id',
      limit: '100',
      until: '1773900000',
    });
    expect(second?.init.headers).toEqual({ authorization: `Bearer ${TOKENS.accessToken}` });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('goes on after an empty page that has a next one', async () => {
    reply(
      list,
      { body: { data: [], paging: { next: 'https://graph.facebook.com/next?after=a' } } },
      { body: { data: [post] } },
    );
    expect(await fetchPosts()).toHaveLength(1);
    expect(callsTo(list).map(({ url }) => url.searchParams.get('after'))).toEqual([null, 'a']);
  });

  it('drops only the posts without a required field, and warns how many', async () => {
    const data = [
      { ...post, id: 'post-0', permalink: undefined, permalink_url: undefined },
      { ...post, id: 'post-1' },
      { ...post, id: 'post-2', timestamp: null, created_time: null },
      null,
    ];
    reply(list, { body: { data } });
    expect((await fetchPosts()).map(({ externalId }) => externalId)).toEqual(['post-1']);
    expect(vi.mocked(logger.warn).mock.calls).toEqual([
      ['Meta posts without the required data skipped', { count: 3 }],
    ]);
  });

  it('keeps a post whose pictures are not a URL', async () => {
    const pictures = { media_url: '', thumbnail_url: 'none', full_picture: '' };
    reply(list, { body: { data: [{ ...post, ...pictures }] } });
    const [result] = await fetchPosts();
    expect(result?.externalId).toBe(post?.id);
    expect(result?.thumbnailUrl).toBeUndefined();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('keeps a post whose optional fields are not as expected', async () => {
    const odd = {
      ...{ caption: null, like_count: null, comments_count: 'many' },
      ...{ message: null, attachments: { data: [null] }, shares: {} },
      ...{ reactions: { summary: null }, comments: null },
    };
    reply(list, { body: { data: [{ ...post, ...odd, id: 'odd' }] } });
    reply('/insights', { body: { data: [] } });
    const [result] = await fetchPosts();
    expect(result).toMatchObject({ externalId: 'odd', caption: undefined });
    expect(Object.values(result?.metrics ?? {}).every((value) => value === undefined)).toBe(true);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('fails when a successful answer has no list', async () => {
    reply(list, { body: {} });
    expect(await failure(fetchPosts())).toMatchObject({
      kind: 'permanent',
      message: 'Unexpected response from Meta',
    });
  });

  it('still fails when the answer is not a list', async () => {
    reply(list, { body: { data: 'private text' } });
    expect(await failure(fetchPosts())).toMatchObject({
      kind: 'permanent',
      message: 'Unexpected response from Meta',
    });
  });

  it('leaves out the posts from before the range', async () => {
    const old = { timestamp: '2026-03-17T23:59:59+0000', created_time: '2026-03-17T23:59:59+0000' };
    reply(list, { body: { data: [{ ...post, ...old }] } });
    expect(await fetchPosts()).toEqual([]);
    expect(callsTo('/insights')).toHaveLength(0);
  });

  it('stops at the page cap and warns that there were more', async () => {
    const next = 'https://graph.facebook.com/next?after=a&access_token=fixture-secret';
    reply(list, { body: { data: [], paging: { next } } });
    await fetchPosts();
    expect(callsTo(list)).toHaveLength(10);
    const path = callsTo(list)[0]?.url.pathname.replace('/v27.0/', '');
    expect(vi.mocked(logger.warn).mock.calls).toEqual([
      ['Meta list cut at the page cap', { path, pages: 10 }],
    ]);
  });

  it('does not warn when the last page allowed is the last one', async () => {
    const more = {
      body: { data: [], paging: { next: 'https://graph.facebook.com/next?after=a' } },
    };
    reply(list, ...Array.from({ length: 9 }, () => more), { body: { data: [] } });
    await fetchPosts();
    expect(callsTo(list)).toHaveLength(10);
    expect(logger.warn).not.toHaveBeenCalled();
  });
});

describe('media types', () => {
  it.each([
    ['IMAGE', 'image'],
    ['VIDEO', 'video'],
    ['CAROUSEL_ALBUM', 'carousel'],
    ['SOMETHING_NEW', 'image'],
  ])('reads an Instagram %s as %s, with its insights', async (type, mediaType) => {
    reply('/media', { body: { data: [{ ...instagramMedia.data[0], media_type: type }] } });
    const [post] = await instagramProvider.fetchRecentPosts(TOKENS, 'ig-1', SINCE);
    expect(post).toMatchObject({ mediaType, metrics: { views: 71, reach: 33 } });
    expect(callsTo('/insights')[0]?.url.searchParams.get('metric')).toBe(
      'views,reach,saved,shares',
    );
  });

  it.each([
    ['photo', 'image'],
    ['video', 'video'],
    ['album', 'carousel'],
    ['something_new', 'text'],
  ])('reads a Page post with a %s as %s', async (type, mediaType) => {
    const attachments = { data: [{ media_type: type }] };
    reply('/published_posts', { body: { data: [{ ...pagePosts.data[0], attachments }] } });
    const [post] = await facebookProvider.fetchRecentPosts(TOKENS, 'page-1', SINCE);
    expect(post?.mediaType).toBe(mediaType);
  });

  it('reads a Page post without attachments as text', async () => {
    reply('/published_posts', {
      body: { data: [{ ...pagePosts.data[0], attachments: undefined }] },
    });
    const [post] = await facebookProvider.fetchRecentPosts(TOKENS, 'page-1', SINCE);
    expect(post?.mediaType).toBe('text');
  });
});
