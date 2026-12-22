import type { SocialProvider } from '../types';
import { fetchAccounts } from './accounts';
import { fetchInstagramMetrics, fetchPageMetrics } from './metrics';
import { exchangeUserToken, getAuthorizationUrl, isConfigured, refreshTokens } from './oauth';
import { fetchInstagramPosts, fetchPagePosts } from './posts';

/** Professional Instagram accounts linked to a Facebook Page. */
export const instagramProvider: SocialProvider = {
  platform: 'instagram',
  capabilities: {
    metrics: {
      followers: true,
      impressions: false,
      reach: true,
      engagements: false,
      profileViews: false,
    },
  },
  isConfigured,
  getAuthorizationUrl,
  async exchangeCode(p) {
    return fetchAccounts(await exchangeUserToken(p, 'instagram'), 'instagram');
  },
  refreshTokens,
  fetchDailyMetrics: fetchInstagramMetrics,
  fetchRecentPosts: fetchInstagramPosts,
};

/** Facebook Pages. */
export const facebookProvider: SocialProvider = {
  platform: 'facebook',
  capabilities: {
    metrics: {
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
    return fetchAccounts(await exchangeUserToken(p, 'facebook'), 'facebook');
  },
  refreshTokens,
  fetchDailyMetrics: fetchPageMetrics,
  fetchRecentPosts: fetchPagePosts,
};
