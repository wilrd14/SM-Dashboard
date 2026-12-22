import { z } from 'zod';

import type {
  AuthorizedAccount,
  DailyAccountMetrics,
  ExternalPostData,
  SocialProvider,
  TokenSet,
} from '../types';
import { apiGet, pagedGet } from './api';
import { ProviderError } from '../types';
import {
  exchangeUserToken,
  getAuthorizationUrl,
  isConfigured,
  makePageRefreshToken,
  refreshTokens,
} from './oauth';
import {
  accountsSchema,
  instagramMediaListSchema,
  instagramProfileSchema,
  metricsSchema,
  pagePostsSchema,
} from './schemas';

// OAuth: https://developers.facebook.com/docs/facebook-login/guides/advanced/manual-flow/
// Page list and linked IG account: https://developers.facebook.com/docs/instagram-api/overview#facebook-login
// Page feed: https://developers.facebook.com/docs/graph-api/reference/page/feed
// Instagram media: https://developers.facebook.com/docs/instagram-api/reference/ig-user/media
// Page insights: https://developers.facebook.com/docs/graph-api/reference/insights/
// Instagram insights: https://developers.facebook.com/documentation/instagram-platform/api-reference/instagram-user/insights
// Deprecated Page impression metrics and replacements: https://developers.facebook.com/documentation/pages-api/platforminsights/page/deprecated-metrics
// Per-post insights: https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/insights
// Facebook post insights: https://developers.facebook.com/docs/graph-api/reference/post/insights
const PAGE_FIELDS = 'id,name,link,followers_count,instagram_business_account';
const IG_PROFILE_FIELDS = 'id,username,name,profile_picture_url,followers_count';
const PAGE_INSIGHTS = 'page_follows,page_views_total';
const IG_INSIGHTS = 'reach';
const PAGE_POST_FIELDS =
  'id,message,created_time,permalink_url,full_picture,attachments{media_type},shares,reactions.limit(0).summary(true),comments.limit(0).summary(true)';
const IG_MEDIA_FIELDS =
  'id,caption,timestamp,media_type,media_url,thumbnail_url,permalink,like_count,comments_count';
const IG_POST_INSIGHTS = 'views,reach,saved,shares,total_interactions';
const FB_POST_INSIGHTS = 'post_media_view';

type Platform = 'instagram' | 'facebook';

function tokens(accessToken: string): TokenSet {
  return { accessToken, scopes: [] };
}

async function fetchAccounts(
  userToken: TokenSet,
  platform: Platform,
): Promise<AuthorizedAccount[]> {
  const pages = await pagedGet(
    'me/accounts',
    { fields: PAGE_FIELDS },
    userToken.accessToken,
    accountsSchema,
  );
  const all = pages.flatMap(({ data }) => data);
  const accounts: AuthorizedAccount[] = [];
  for (const page of platform === 'instagram' ? all : []) {
    if (!page.access_token || !page.instagram_business_account) continue;
    const ig = await apiGet(
      page.instagram_business_account.id,
      { fields: IG_PROFILE_FIELDS },
      page.access_token,
      instagramProfileSchema,
    );
    accounts.push({
      tokens: {
        ...tokens(page.access_token),
        refreshToken: makePageRefreshToken(userToken.accessToken, page.id),
        scopes: userToken.scopes,
      },
      profile: {
        externalId: ig.id,
        handle: ig.username ?? ig.name ?? ig.id,
        displayName: ig.name ?? ig.username ?? ig.id,
        avatarUrl: ig.profile_picture_url,
        profileUrl: ig.username
          ? `https://www.instagram.com/${ig.username}/`
          : 'https://www.instagram.com/',
      },
    });
  }
  for (const page of platform === 'facebook' ? all : []) {
    if (!page.access_token) continue;
    accounts.push({
      tokens: {
        ...tokens(page.access_token),
        refreshToken: makePageRefreshToken(userToken.accessToken, page.id),
        scopes: userToken.scopes,
      },
      profile: {
        externalId: page.id,
        handle: page.name ?? page.id,
        displayName: page.name ?? page.id,
        avatarUrl: undefined,
        profileUrl: page.link ?? `https://www.facebook.com/${page.id}`,
      },
    });
  }
  return [...new Map(accounts.map((account) => [account.profile.externalId, account])).values()];
}

function metricRows(
  data: z.output<typeof metricsSchema>['data'],
): Map<string, Record<string, number>> {
  const rows = new Map<string, Record<string, number>>();
  for (const metric of data) {
    for (const point of metric.values) {
      if (!point.end_time || typeof point.value !== 'number') continue;
      // Meta's end_time marks the boundary after the measured day, so assign it to the previous UTC day.
      const date = new Date(new Date(point.end_time).getTime() - 86400000).toISOString().slice(0, 10);
      rows.set(date, { ...rows.get(date), [metric.name]: point.value });
    }
  }
  return rows;
}

async function fetchMetrics(
  platform: Platform,
  token: TokenSet,
  id: string,
  from: string,
  to: string,
) {
  const params: Record<string, string> =
    platform === 'instagram'
      ? { metric: IG_INSIGHTS, period: 'day', metric_type: 'time_series', since: from, until: to }
      : { metric: PAGE_INSIGHTS, period: 'day', since: from, until: to };
  const result = await apiGet(`${id}/insights`, params, token.accessToken, metricsSchema);
  const rows = metricRows(result.data);
  const profile = platform === 'instagram'
    ? await apiGet(id, { fields: 'id,followers_count' }, token.accessToken, instagramProfileSchema)
    : undefined;
  if (profile?.followers_count !== undefined) rows.set(to, { ...rows.get(to), followers_count: profile.followers_count });
  return [...rows].filter(([date]) => date >= from && date <= to).map(([date, row]): DailyAccountMetrics =>
    platform === 'instagram'
      ? {
          date,
          followers: row.followers_count,
          reach: row.reach,
        }
      : {
          date,
          followers: row.page_follows,
          profileViews: row.page_views_total,
        },
  );
}

function instagramPost(
  post: z.output<typeof instagramMediaListSchema>['data'][number],
): ExternalPostData {
  return {
    externalId: post.id,
    publishedAt: post.timestamp,
    caption: post.caption,
    permalink: post.permalink,
    mediaType:
      post.media_type === 'IMAGE' ? 'image' : post.media_type === 'VIDEO' ? 'video' : 'carousel',
    thumbnailUrl: post.thumbnail_url ?? post.media_url,
    metrics: { likes: post.like_count, comments: post.comments_count },
  };
}

function facebookPost(post: z.output<typeof pagePostsSchema>['data'][number]): ExternalPostData {
  const type = post.attachments?.data[0]?.media_type;
  return {
    externalId: post.id,
    publishedAt: post.created_time,
    caption: post.message,
    permalink: post.permalink_url,
    mediaType: type === 'album' ? 'carousel' : type === 'video' ? 'video' : type === 'photo' ? 'image' : 'text',
    thumbnailUrl: post.full_picture,
    metrics: {
      likes: post.reactions?.summary.total_count,
      comments: post.comments?.summary.total_count,
      shares: post.shares?.count,
    },
  };
}

function insightValue(
  data: z.output<typeof metricsSchema>['data'],
  name: string,
): number | undefined {
  const metric = data.find((item) => item.name === name);
  const value = metric?.values[0]?.value;
  return typeof value === 'number' ? value : undefined;
}

async function fetchInstagramPost(
  accessToken: string,
  post: z.output<typeof instagramMediaListSchema>['data'][number],
): Promise<ExternalPostData> {
  const base = instagramPost(post);
  if (post.media_type === 'CAROUSEL_ALBUM') return base;
  const { data } = await apiGet(
    `${post.id}/insights`,
    { metric: IG_POST_INSIGHTS },
    accessToken,
    metricsSchema,
  );
  return {
    ...base,
    metrics: {
      ...base.metrics,
      views: insightValue(data, 'views'),
      reach: insightValue(data, 'reach'),
      saves: insightValue(data, 'saved'),
      shares: insightValue(data, 'shares'),
    },
  };
}

async function fetchFacebookPost(
  accessToken: string,
  post: z.output<typeof pagePostsSchema>['data'][number],
): Promise<ExternalPostData> {
  const { data } = await apiGet(
    `${post.id}/insights`,
    { metric: FB_POST_INSIGHTS, period: 'lifetime' },
    accessToken,
    metricsSchema,
  );
  const base = facebookPost(post);
  return {
    ...base,
    metrics: { ...base.metrics, views: insightValue(data, 'post_media_view') },
  };
}

function createProvider(platform: Platform): SocialProvider {
  return {
    platform,
    capabilities: {
      metrics:
        platform === 'instagram'
          ? {
              followers: true,
              impressions: false,
              reach: true,
              engagements: false,
              profileViews: false,
            }
          : {
              followers: true,
              impressions: false,
              reach: false,
              engagements: false,
              profileViews: true,
            },
    },
    isConfigured,
    getAuthorizationUrl,
    async exchangeCode(p) {
      const userToken = await exchangeUserToken(p);
      return fetchAccounts(userToken, platform);
    },
    refreshTokens,
    fetchDailyMetrics(token, id, from, to) {
      return fetchMetrics(platform, token, id, from, to);
    },
    async fetchRecentPosts(token, id, since) {
      const path = platform === 'instagram' ? `${id}/media` : `${id}/published_posts`;
      const params =
        platform === 'instagram'
          ? { fields: IG_MEDIA_FIELDS, since: String(Math.floor(since.getTime() / 1000)) }
          : { fields: PAGE_POST_FIELDS, since: String(Math.floor(since.getTime() / 1000)) };
      if (platform === 'instagram') {
        const pages = await pagedGet(path, params, token.accessToken, instagramMediaListSchema);
        const posts = pages
          .flatMap(({ data }) => data)
          .filter((post) => post.timestamp >= since)
        const result: ExternalPostData[] = [];
        for (let i = 0; i < posts.length; i += 5) {
          result.push(...await Promise.all(posts.slice(i, i + 5).map(async (post) => {
            try { return await fetchInstagramPost(token.accessToken, post); }
            catch (error) { if (error instanceof ProviderError && error.kind === 'permanent') return instagramPost(post); throw error; }
          })));
        }
        return result;
      }
      const pages = await pagedGet(path, params, token.accessToken, pagePostsSchema);
      const posts = pages
        .flatMap(({ data }) => data)
        .filter((post) => post.created_time >= since)
      const result: ExternalPostData[] = [];
      for (let i = 0; i < posts.length; i += 5) {
        result.push(...await Promise.all(posts.slice(i, i + 5).map(async (post) => {
          try { return await fetchFacebookPost(token.accessToken, post); }
          catch (error) { if (error instanceof ProviderError && error.kind === 'permanent') return facebookPost(post); throw error; }
        })));
      }
      return result;
    },
  };
}

export const instagramProvider = createProvider('instagram');
export const facebookProvider = createProvider('facebook');
