import { getEnv } from '@/shared/config/env';

import {
  ProviderError,
  type DailyAccountMetrics,
  type ExternalPostData,
  type ExternalProfile,
  type SocialProvider,
  type TokenSet,
} from '../types';

const MEDIA_TYPES = ['text', 'image', 'video', 'carousel'] as const;

function hash(value: string): number {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

function seeded(seed: number): number {
  const value = Math.sin(seed) * 10000;
  return value - Math.floor(value);
}

function eachDate(from: string, to: string): string[] {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end) || start > end) {
    throw new ProviderError('permanent', 'Invalid metrics date range');
  }
  const dates: string[] = [];
  for (let time = start; time <= end; time += 86_400_000) {
    dates.push(new Date(time).toISOString().slice(0, 10));
  }
  return dates;
}

/** Mock accounts encode the handle in the external id, or carry it in the access token. */
function identity(tokens: TokenSet, externalId: string): string {
  return `${externalId} ${tokens.accessToken}`.toLowerCase();
}

function assertSyncAllowed(tokens: TokenSet, externalId: string): void {
  const value = identity(tokens, externalId);
  if (value.includes('fail-auth')) {
    throw new ProviderError('auth', 'Mock account requires reauthentication');
  }
  if (value.includes('fail-temp')) {
    throw new ProviderError('temporary', 'Mock temporary sync failure');
  }
  if (value.includes('fail')) {
    throw new ProviderError('permanent', 'Mock sync failure');
  }
}

function profileFromCode(code: string): ExternalProfile {
  const handle = code.replace(/^mock-/, '') || 'mock_account';
  const externalId = `mock-${handle}`;
  return {
    externalId,
    handle,
    displayName: `Cuenta mock ${handle}`,
    profileUrl: `https://example.com/mock/${handle}`,
  };
}

export const mockProvider: SocialProvider = {
  platform: 'mock',
  capabilities: {
    metrics: {
      followers: true,
      impressions: true,
      reach: true,
      engagements: true,
      profileViews: true,
    },
  },
  isConfigured() {
    return getEnv().ENABLE_MOCK_PROVIDER === 'true';
  },
  getAuthorizationUrl({ state, redirectUri }) {
    const url = new URL(redirectUri);
    url.searchParams.set('code', 'mock-demo');
    url.searchParams.set('state', state);
    return url.toString();
  },
  async exchangeCode({ code }) {
    const profile = profileFromCode(code);
    return [
      {
        profile,
        tokens: {
          accessToken: `mock-access-${profile.handle}`,
          refreshToken: `mock-refresh-${profile.handle}`,
          scopes: ['profile.read', 'metrics.read'],
        },
      },
    ];
  },
  async refreshTokens(tokens) {
    return {
      ...tokens,
      accessToken: tokens.accessToken,
      expiresAt: new Date(Date.now() + 3_600_000),
    };
  },
  async fetchDailyMetrics(tokens, externalId, from, to) {
    assertSyncAllowed(tokens, externalId);
    const seedBase = hash(externalId);
    return eachDate(from, to).map((date, index) => {
      const noise = Math.floor(seeded(seedBase + index + hash(date)) * 400);
      const row: DailyAccountMetrics = {
        date,
        followers: 1000 + (seedBase % 500) + index,
        impressions: 2000 + noise,
        reach: 1200 + noise,
        engagements: 40 + (noise % 30),
        profileViews: 10 + (noise % 12),
      };
      return row;
    });
  },
  async fetchRecentPosts(tokens, externalId, since) {
    assertSyncAllowed(tokens, externalId);
    const seedBase = hash(externalId);
    const count = 5;
    return Array.from({ length: count }, (_, index) => {
      const publishedAt = new Date(since.getTime() + (index + 1) * 86_400_000);
      publishedAt.setUTCHours(12, 0, 0, 0);
      const likes = 5 + Math.floor(seeded(seedBase + index) * 40);
      const comments = Math.floor(seeded(seedBase + index + 9) * 8);
      const shares = Math.floor(seeded(seedBase + index + 3) * 5);
      const saves = Math.floor(seeded(seedBase + index + 6) * 4);
      const post: ExternalPostData = {
        externalId: `${externalId}-post-${index + 1}`,
        publishedAt,
        caption: `Publicación mock ${index + 1}`,
        permalink: `https://example.com/mock/posts/${externalId}-${index + 1}`,
        mediaType: MEDIA_TYPES[index % MEDIA_TYPES.length] ?? 'text',
        metrics: {
          impressions: 100 + index * 3,
          reach: 70 + index * 2,
          likes,
          comments,
          shares,
          saves,
          views: 20 + index,
        },
      };
      return post;
    });
  },
};
