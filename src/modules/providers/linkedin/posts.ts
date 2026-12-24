import type { ExternalPostData } from '../types';
import { apiGet, encoded, hasNextPage, optionalData, organizationUrn } from './api';
import { postsPageSchema, shareStatisticsSchema, type Post } from './schemas';

// Maximum count is 100: https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api
const POSTS_PATH = '/posts';
// https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/share-statistics
const SHARE_STATISTICS_PATH = '/organizationalEntityShareStatistics';

const PAGE_SIZE = 100;
// shortcut: at most 500 posts per sync, raise it if a page publishes more than that in 90 days.
const MAX_PAGES = 5;
// shortcut: 20 URNs per statistics request, lower it if LinkedIn rejects long lists.
const STATS_BATCH = 20;

type PostStats = ExternalPostData['metrics'];

function publishedTime(post: Post): number | undefined {
  return post.publishedAt ?? post.createdAt;
}

/** Drafts and dark posts, which only run as ads, are not content of the page. */
function isPagePost(post: Post, since: Date): boolean {
  const time = publishedTime(post);
  return (
    post.lifecycleState === 'PUBLISHED' &&
    post.distribution?.feedDistribution !== 'NONE' &&
    time !== undefined &&
    time >= since.getTime()
  );
}

function mediaType(content: Post['content']): ExternalPostData['mediaType'] {
  if (content?.multiImage !== undefined || content?.carousel !== undefined) {
    return 'carousel';
  }
  const media = content?.media?.id ?? '';
  if (media.startsWith('urn:li:video:')) {
    return 'video';
  }
  return media.startsWith('urn:li:image:') ? 'image' : 'text';
}

// Commentary uses the little text format:
// https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/little-text-format
export function plainText(commentary: string): string {
  return commentary
    .replace(/\{hashtag\|\\?([#＃])\|([^}]*)\}/g, '$1$2')
    .replace(/@\[([^\]]*)\]\(urn:li:[^)]*\)/g, '@$1')
    .replace(/\\([|{}@[\]()<>#\\*_~])/g, '$1');
}

async function fetchPosts(accessToken: string, urn: string, since: Date): Promise<Post[]> {
  const posts = new Map<string, Post>();
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const query = `q=author&author=${encoded(urn)}&sortBy=CREATED&count=${PAGE_SIZE}&start=${page * PAGE_SIZE}`;
    const { elements, paging } = await apiGet(POSTS_PATH, query, accessToken, postsPageSchema);
    for (const post of elements.filter((item) => isPagePost(item, since))) {
      if (!posts.has(post.id)) {
        posts.set(post.id, post);
      }
    }
    // A post can be published after it was created, so older pages are not skipped.
    const more = hasNextPage(paging) || elements.length === PAGE_SIZE;
    if (!more || elements.length === 0) {
      break;
    }
  }
  return [...posts.values()];
}

function statsQuery(urn: string, param: 'shares' | 'ugcPosts', ids: string[]): string {
  const list = ids.map(encoded).join(',');
  return `q=organizationalEntity&organizationalEntity=${encoded(urn)}&${param}=List(${list})`;
}

/** Posts without actions or impressions are left out of the answer and count as 0. */
async function fetchPostStats(
  accessToken: string,
  urn: string,
  posts: Post[],
): Promise<Map<string, PostStats>> {
  const stats = new Map<string, PostStats>();
  const zero: PostStats = { impressions: 0, reach: 0, likes: 0, comments: 0, shares: 0 };
  for (const post of posts) {
    if (/^urn:li:(share|ugcPost):\d+$/.test(post.id)) {
      stats.set(post.id, zero);
    }
  }
  const groups = [
    ['shares', /^urn:li:share:/],
    ['ugcPosts', /^urn:li:ugcPost:/],
  ] as const;
  for (const [param, pattern] of groups) {
    const ids = posts.map((post) => post.id).filter((id) => pattern.test(id));
    for (let i = 0; i < ids.length; i += STATS_BATCH) {
      const batch = ids.slice(i, i + STATS_BATCH);
      const query = statsQuery(urn, param, batch);
      const result = await optionalData(
        apiGet(SHARE_STATISTICS_PATH, query, accessToken, shareStatisticsSchema),
      );
      if (!result) {
        // Unknown, not 0: these posts go without metrics.
        batch.forEach((id) => stats.delete(id));
        continue;
      }
      for (const element of result.elements) {
        const id = element.share ?? element.ugcPost;
        if (!id || !stats.has(id)) {
          continue;
        }
        const s = element.totalShareStatistics;
        stats.set(id, {
          impressions: s.impressionCount,
          reach: s.uniqueImpressionsCount ?? s.uniqueImpressionsCounts,
          likes: s.likeCount,
          comments: s.commentCount,
          shares: s.shareCount,
        });
      }
    }
  }
  return stats;
}

export async function fetchRecentPosts(
  accessToken: string,
  externalId: string,
  since: Date,
): Promise<ExternalPostData[]> {
  const urn = organizationUrn(externalId);
  const posts = await fetchPosts(accessToken, urn, since);
  const stats = await fetchPostStats(accessToken, urn, posts);
  return posts.map((post) => ({
    externalId: post.id,
    publishedAt: new Date(publishedTime(post) ?? 0),
    caption: post.commentary === undefined ? undefined : plainText(post.commentary),
    // https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api
    permalink: `https://www.linkedin.com/feed/update/${post.id}/`,
    mediaType: mediaType(post.content),
    metrics: stats.get(post.id) ?? {},
  }));
}
