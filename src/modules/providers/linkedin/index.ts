import type { SocialProvider } from '../types';
import { fetchDailyMetrics } from './metrics';
import { exchangeCodeForTokens, getAuthorizationUrl, isConfigured, refreshTokens } from './oauth';
import { fetchAdministeredProfiles } from './organizations';
import { fetchRecentPosts } from './posts';

// Community Management API for company pages:
// https://learn.microsoft.com/en-us/linkedin/marketing/community-management/community-management-overview
// Daily limits depend on the app and are shown in the Developer Portal; exceeding them answers 429.
// The Development tier allows 500 calls a day per app and 100 per member:
// https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/rate-limits
// https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access
export const linkedinProvider: SocialProvider = {
  platform: 'linkedin',
  // Daily share statistics give impressions, unique impressions (reach) and interactions;
  // page statistics give page views; networkSizes gives the current follower total.
  // https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/share-statistics
  // https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/page-statistics
  capabilities: {
    metrics: {
      followers: true,
      impressions: true,
      reach: true,
      engagements: true,
      profileViews: true,
    },
  },
  isConfigured,
  getAuthorizationUrl,

  /** Every organization the user administers, each with the same token of that authorization. */
  async exchangeCode(p) {
    const tokens = await exchangeCodeForTokens(p);
    const profiles = await fetchAdministeredProfiles(tokens.accessToken);
    return profiles.map((profile) => ({ tokens: { ...tokens }, profile }));
  },

  refreshTokens,

  fetchDailyMetrics: ({ accessToken }, externalId, from, to) =>
    fetchDailyMetrics(accessToken, externalId, from, to),

  fetchRecentPosts: ({ accessToken }, externalId, since) =>
    fetchRecentPosts(accessToken, externalId, since),
};
