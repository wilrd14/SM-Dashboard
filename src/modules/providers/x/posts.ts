import { logger } from '@/shared/lib/logger';

import type { ExternalPostData } from '../types';
import { apiGet } from './api';
import { postsSchema, type XMedia, type XPost } from './schemas';

// Parameters and limits (900 requests per user every 15 minutes):
// https://docs.x.com/x-api/users/get-posts
// https://docs.x.com/x-api/fundamentals/rate-limits
const USERS_URL = 'https://api.x.com/2/users';
const MIN_PAGE_SIZE = 5;

/**
 * X charges for each post read (0.005 USD, or 0.001 USD for the owner of the app), so a sync reads
 * at most the 50 newest: https://docs.x.com/x-api/getting-started/pricing
 */
const MAX_POSTS = 50;
/** `exclude` can leave pages short or empty, so the number of posts alone does not end the loop. */
const MAX_PAGES = 5;

const MEDIA_TYPES = new Map<string, ExternalPostData['mediaType']>([
  ['photo', 'image'],
  ['video', 'video'],
  ['animated_gif', 'video'],
]);

function mediaOf(post: XPost, media: Map<string, XMedia>) {
  const keys = post.attachments?.media_keys ?? [];
  const [key] = keys;
  if (key === undefined) {
    return { mediaType: 'text' as const, thumbnailUrl: undefined };
  }
  const first = media.get(key);
  return {
    // An attachment X gives no details of is at least something visual.
    mediaType:
      keys.length > 1 ? ('carousel' as const) : (MEDIA_TYPES.get(first?.type ?? '') ?? 'image'),
    thumbnailUrl: first?.type === 'photo' ? first.url : first?.preview_image_url,
  };
}

function toPost(post: XPost, media: Map<string, XMedia>): ExternalPostData {
  const metrics = post.public_metrics;
  const reposts = metrics?.repost_count ?? metrics?.retweet_count;
  const quotes = metrics?.quote_count;
  return {
    externalId: post.id,
    publishedAt: post.created_at,
    caption: post.text || undefined,
    // Redirects to the post without needing the user name, which would cost another read.
    permalink: `https://x.com/i/web/status/${post.id}`,
    ...mediaOf(post, media),
    metrics: {
      impressions: metrics?.impression_count,
      likes: metrics?.like_count,
      comments: metrics?.reply_count,
      shares: reposts !== undefined && quotes !== undefined ? reposts + quotes : undefined,
      saves: metrics?.bookmark_count,
    },
  };
}

/** Own posts since a date, newest first, without replies or reposts and up to `MAX_POSTS`. */
export async function fetchPosts(
  accessToken: string,
  userId: string,
  since: Date,
): Promise<ExternalPostData[]> {
  const posts: ExternalPostData[] = [];
  let remaining = MAX_POSTS;
  let skipped = 0;
  let nextToken: string | undefined;

  for (let page = 0; page < MAX_PAGES && remaining >= MIN_PAGE_SIZE; page += 1) {
    const { data, includes, meta } = await apiGet(
      `${USERS_URL}/${encodeURIComponent(userId)}/tweets`,
      {
        max_results: String(remaining),
        start_time: since.toISOString(),
        exclude: 'replies,retweets',
        'post.fields': 'attachments,created_at,public_metrics',
        expansions: 'attachments.media_keys',
        'media.fields': 'type,url,preview_image_url',
        ...(nextToken ? { pagination_token: nextToken } : {}),
      },
      accessToken,
      postsSchema,
    );
    const media = new Map(
      includes?.media?.flatMap((item) => (item ? [[item.media_key, item] as const] : [])),
    );
    for (const post of data ?? []) {
      if (post) {
        posts.push(toPost(post, media));
      } else {
        skipped += 1;
      }
    }
    remaining -= data?.length ?? 0;
    nextToken = meta?.next_token;
    if (!nextToken) {
      break;
    }
  }

  if (skipped > 0) {
    logger.warn('X posts without the required data skipped', { count: skipped });
  }
  return posts;
}
