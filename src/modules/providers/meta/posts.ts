import { z } from 'zod';

import { logger } from '@/shared/lib/logger';

import type { ExternalPostData, TokenSet } from '../types';
import { apiGet, pagedGet, unlessPermanent } from './api';
import {
  instagramMediaListSchema,
  instagramMediaSchema,
  metricsSchema,
  pagePostSchema,
  pagePostsSchema,
} from './schemas';

type PostMetrics = ExternalPostData['metrics'];

// https://developers.facebook.com/docs/instagram-api/reference/ig-user/media
const IG_MEDIA_FIELDS =
  'id,caption,timestamp,media_type,media_url,thumbnail_url,permalink,like_count,comments_count';
// https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/insights
const IG_POST_INSIGHTS = 'views,reach,saved,shares';
// Posts by the Page itself, without those of its visitors:
// https://developers.facebook.com/docs/graph-api/reference/page/published_posts/
const PAGE_POST_FIELDS =
  'id,message,created_time,permalink_url,full_picture,attachments{media_type},shares,reactions.limit(0).summary(true),comments.limit(0).summary(true)';
// https://developers.facebook.com/docs/graph-api/reference/post/insights
const PAGE_POST_INSIGHTS = 'post_media_view';

/** Insights need one request per post, so only a few run at a time. */
const INSIGHTS_BATCH = 5;

function unixSeconds(date: Date): string {
  return String(Math.floor(date.getTime() / 1000));
}

const INSTAGRAM_MEDIA_TYPES = new Map<string, ExternalPostData['mediaType']>([
  ['CAROUSEL_ALBUM', 'carousel'],
  ['VIDEO', 'video'],
  ['IMAGE', 'image'],
]);

function instagramPost(post: z.output<typeof instagramMediaSchema>): ExternalPostData {
  return {
    externalId: post.id,
    publishedAt: post.timestamp,
    caption: post.caption,
    permalink: post.permalink,
    mediaType: INSTAGRAM_MEDIA_TYPES.get(post.media_type) ?? 'image',
    thumbnailUrl: post.thumbnail_url ?? post.media_url,
    metrics: { likes: post.like_count, comments: post.comments_count },
  };
}

// https://developers.facebook.com/docs/graph-api/reference/story-attachment/
const PAGE_MEDIA_TYPES = new Map<string | undefined, ExternalPostData['mediaType']>([
  ['album', 'carousel'],
  ['video', 'video'],
  ['photo', 'image'],
]);

function pagePost(post: z.output<typeof pagePostSchema>): ExternalPostData {
  return {
    externalId: post.id,
    publishedAt: post.created_time,
    caption: post.message,
    permalink: post.permalink_url,
    mediaType: PAGE_MEDIA_TYPES.get(post.attachments?.data[0]?.media_type) ?? 'text',
    thumbnailUrl: post.full_picture,
    metrics: {
      likes: post.reactions?.summary.total_count,
      comments: post.comments?.summary.total_count,
      shares: post.shares?.count,
    },
  };
}

/** Posts of all the pages, without those that lack required data. */
function validPosts<Post>(pages: { data: (Post | null)[] }[]): Post[] {
  const posts = pages.flatMap(({ data }) => data);
  const valid = posts.filter((post) => post !== null);
  const count = posts.length - valid.length;
  if (count > 0) logger.warn('Meta posts without the required data skipped', { count });
  return valid;
}

/** Values of a post's insights by metric name. */
async function fetchPostInsights(
  accessToken: string,
  postId: string,
  params: Record<string, string>,
): Promise<Record<string, number | undefined>> {
  const { data } = await apiGet(`${postId}/insights`, params, accessToken, metricsSchema);
  return Object.fromEntries(data.map(({ name, values }) => [name, values[0]?.value]));
}

/** Adds the insights to each post. A post whose insights Meta refuses keeps its other data. */
async function withInsights(
  posts: ExternalPostData[],
  fetchInsights: (postId: string) => Promise<PostMetrics>,
): Promise<ExternalPostData[]> {
  const result: ExternalPostData[] = [];
  for (let start = 0; start < posts.length; start += INSIGHTS_BATCH) {
    const batch = posts.slice(start, start + INSIGHTS_BATCH).map(async (post) => {
      const insights = await unlessPermanent(fetchInsights(post.externalId), () => ({}));
      return { ...post, metrics: { ...post.metrics, ...insights } };
    });
    result.push(...(await Promise.all(batch)));
  }
  return result;
}

export async function fetchInstagramPosts(
  { accessToken }: TokenSet,
  id: string,
  since: Date,
): Promise<ExternalPostData[]> {
  const params = { fields: IG_MEDIA_FIELDS, since: unixSeconds(since) };
  const pages = await pagedGet(`${id}/media`, params, accessToken, instagramMediaListSchema);
  const posts = validPosts(pages).map(instagramPost);
  return withInsights(
    posts.filter(({ publishedAt }) => publishedAt >= since),
    async (postId): Promise<PostMetrics> => {
      const insights = await fetchPostInsights(accessToken, postId, { metric: IG_POST_INSIGHTS });
      return {
        views: insights.views,
        reach: insights.reach,
        saves: insights.saved,
        shares: insights.shares,
      };
    },
  );
}

export async function fetchPagePosts(
  { accessToken }: TokenSet,
  id: string,
  since: Date,
): Promise<ExternalPostData[]> {
  const params = { fields: PAGE_POST_FIELDS, since: unixSeconds(since) };
  const pages = await pagedGet(`${id}/published_posts`, params, accessToken, pagePostsSchema);
  const posts = validPosts(pages).map(pagePost);
  return withInsights(
    posts.filter(({ publishedAt }) => publishedAt >= since),
    async (postId): Promise<PostMetrics> => {
      const params = { metric: PAGE_POST_INSIGHTS, period: 'lifetime' };
      const insights = await fetchPostInsights(accessToken, postId, params);
      return { views: insights.post_media_view };
    },
  );
}
