import type {
  DailyAccountMetrics,
  ExternalPostData,
  ExternalProfile,
  SocialProvider,
} from '../types';
import { displayRequest } from './api';
import { exchangeCodeForTokens, getAuthorizationUrl, isConfigured, refreshTokens } from './oauth';
import {
  userInfoResponseSchema,
  userStatsResponseSchema,
  videoListResponseSchema,
  type TikTokVideo,
} from './schemas';

// Display API v2 endpoints. Rate limit: 600 requests/min (1-minute sliding window):
// https://developers.tiktok.com/doc/tiktok-api-v2-rate-limit/
// User info: https://developers.tiktok.com/doc/display-api-get-user-info/
const USER_INFO_URL = 'https://open.tiktokapis.com/v2/user/info/';
// Video list: https://developers.tiktok.com/doc/display-api-list-videos/
const VIDEO_LIST_URL = 'https://open.tiktokapis.com/v2/video/list/';

const PROFILE_FIELDS =
  'open_id,display_name,avatar_url,username,profile_web_link,profile_deep_link';
const STATS_FIELDS = 'follower_count';
const VIDEO_FIELDS =
  'id,create_time,cover_image_url,share_url,video_description,title,like_count,comment_count,share_count,view_count';

/** API maximum for POST /v2/video/list/ (default is 10). */
const PAGE_SIZE = 20;
// shortcut: at most 500 videos per sync, raise it if an account posts more than that in 90 days.
const MAX_PAGES = 25;

async function fetchProfile(accessToken: string): Promise<ExternalProfile> {
  const url = `${USER_INFO_URL}?${new URLSearchParams({ fields: PROFILE_FIELDS })}`;
  const { data } = await displayRequest(
    url,
    accessToken,
    { method: 'GET' },
    userInfoResponseSchema,
  );
  const { user } = data;
  const handle = user.username || user.display_name || user.open_id;
  const displayName = user.display_name || user.username || user.open_id;
  const profileUrl = user.username
    ? `https://www.tiktok.com/@${user.username}`
    : (user.profile_web_link ?? user.profile_deep_link ?? 'https://www.tiktok.com');
  return {
    externalId: user.open_id,
    handle,
    displayName,
    avatarUrl: user.avatar_url,
    profileUrl,
  };
}

function toPost(video: TikTokVideo): ExternalPostData {
  return {
    externalId: video.id,
    publishedAt: new Date(video.create_time * 1000),
    caption: video.video_description || video.title || undefined,
    permalink: video.share_url ?? `https://www.tiktok.com/video/${video.id}`,
    mediaType: 'video',
    thumbnailUrl: video.cover_image_url,
    metrics: {
      // Display API provides views, not impressions; leave impressions undefined for product choice.
      views: video.view_count,
      likes: video.like_count,
      comments: video.comment_count,
      shares: video.share_count,
    },
  };
}

export const tiktokProvider: SocialProvider = {
  platform: 'tiktok',
  // Display API exposes current follower_count only (no daily history, impressions, reach,
  // daily engagements, or profile views): https://developers.tiktok.com/doc/display-api-get-user-info/
  capabilities: {
    metrics: {
      followers: true,
      impressions: false,
      reach: false,
      engagements: false,
      profileViews: false,
    },
  },
  isConfigured,
  getAuthorizationUrl,
  async exchangeCode(p) {
    const tokens = await exchangeCodeForTokens(p);
    return [{ tokens, profile: await fetchProfile(tokens.accessToken) }];
  },
  refreshTokens,

  /** Dates the current follower total on `to` without inventing past daily values. */
  async fetchDailyMetrics({ accessToken }, _externalId, _from, to): Promise<DailyAccountMetrics[]> {
    const url = `${USER_INFO_URL}?${new URLSearchParams({ fields: STATS_FIELDS })}`;
    const { data } = await displayRequest(
      url,
      accessToken,
      { method: 'GET' },
      userStatsResponseSchema,
    );
    const followers = data.user.follower_count;
    return followers !== undefined ? [{ date: to, followers }] : [];
  },

  async fetchRecentPosts({ accessToken }, _externalId, since): Promise<ExternalPostData[]> {
    const url = `${VIDEO_LIST_URL}?${new URLSearchParams({ fields: VIDEO_FIELDS })}`;
    const posts: ExternalPostData[] = [];
    const seen = new Set<string>();
    let cursor: number | undefined;

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const payload = JSON.stringify({
        max_count: PAGE_SIZE,
        ...(cursor !== undefined ? { cursor } : {}),
      });
      const { data } = await displayRequest(
        url,
        accessToken,
        { method: 'POST', body: payload },
        videoListResponseSchema,
      );
      const recent = data.videos.filter((video) => video.create_time * 1000 >= since.getTime());
      for (const video of recent) {
        if (!seen.has(video.id)) {
          seen.add(video.id);
          posts.push(toPost(video));
        }
      }
      const nextCursor = data.cursor;
      const reachedOlder = recent.length === 0 && data.videos.length > 0;
      const stuck = nextCursor === undefined || nextCursor === cursor;
      if (!data.has_more || reachedOlder || stuck) {
        break;
      }
      cursor = nextCursor;
    }

    return posts;
  },
};
