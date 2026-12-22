import { describe, expect, it, vi } from 'vitest';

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
    reply('/post-3/insights', { status: 400, body: { error: { code: 100 } } });
    const result = await fetchPosts();
    expect(result).toHaveLength(7);
    expect(result[3]?.metrics.comments).toBe(2);
    expect(result.map(({ metrics }) => metrics.views)).toEqual(
      Array.from({ length: 7 }, (_, index) => (index === 3 ? undefined : views)),
    );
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

  it('follows the cursor while there is a next page', async () => {
    const next = 'https://graph.facebook.com/next';
    reply(
      list,
      { body: { data: [{ ...post, id: 'post-0' }], paging: { cursors: { after: 'a' }, next } } },
      { body: { data: [{ ...post, id: 'post-1' }], paging: { cursors: { after: 'b' } } } },
    );
    reply('/insights', { body: insights });
    const result = await fetchPosts();
    expect(result.map(({ externalId }) => externalId)).toEqual(['post-0', 'post-1']);
    expect(callsTo(list).map(({ url }) => url.searchParams.get('after'))).toEqual([null, 'a']);
  });

  it('leaves out the posts from before the range', async () => {
    const old = { timestamp: '2026-03-17T23:59:59+0000', created_time: '2026-03-17T23:59:59+0000' };
    reply(list, { body: { data: [{ ...post, ...old }] } });
    expect(await fetchPosts()).toEqual([]);
    expect(callsTo('/insights')).toHaveLength(0);
  });

  it('stops at the page cap', async () => {
    const next = 'https://graph.facebook.com/next';
    reply(list, { body: { data: [], paging: { cursors: { after: 'a' }, next } } });
    await fetchPosts();
    expect(callsTo(list)).toHaveLength(10);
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
