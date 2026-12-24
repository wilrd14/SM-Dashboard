import type { SocialProvider } from '../types';
import { apiGet } from './api';
import { exchangeCodeForTokens, getAuthorizationUrl, isConfigured, refreshTokens } from './oauth';
import { fetchPosts } from './posts';
import { meSchema } from './schemas';

// Limit: 75 requests per user every 15 minutes. Each one is a paid user read (0.010 USD):
// https://docs.x.com/x-api/users/get-my-user
// https://docs.x.com/x-api/getting-started/pricing
const ME_URL = 'https://api.x.com/2/users/me';

async function fetchMe(accessToken: string) {
  const params = { 'user.fields': 'public_metrics,profile_image_url' };
  const { data } = await apiGet(ME_URL, params, accessToken, meSchema);
  return data;
}

export const xProvider: SocialProvider = {
  platform: 'x',
  // X gives the current follower total and metrics per post, but nothing per account and day:
  // https://docs.x.com/x-api/fundamentals/metrics
  capabilities: {
    metrics: {
      followers: true,
      impressions: false,
      reach: false,
      engagements: false,
      profileViews: false,
    },
  },
  // Reads are paid, so once a day. With 24 h exactly, a cron every 6 h would make it 30 h.
  minSyncIntervalMs: 23 * 3_600_000,
  isConfigured,
  getAuthorizationUrl,
  async exchangeCode(p) {
    const tokens = await exchangeCodeForTokens(p);
    const user = await fetchMe(tokens.accessToken);
    const profile = {
      externalId: user.id,
      handle: user.username,
      displayName: user.name,
      avatarUrl: user.profile_image_url,
      profileUrl: `https://x.com/${user.username}`,
    };
    return [{ tokens, profile }];
  },
  refreshTokens,

  /** Dates the current follower total on `to`: X has no history. */
  async fetchDailyMetrics({ accessToken }, _externalId, _from, to) {
    const followers = (await fetchMe(accessToken)).public_metrics?.followers_count;
    return followers !== undefined ? [{ date: to, followers }] : [];
  },

  fetchRecentPosts: ({ accessToken }, externalId, since) =>
    fetchPosts(accessToken, externalId, since),
};
