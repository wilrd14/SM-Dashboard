export type Platform = 'instagram' | 'facebook' | 'x' | 'linkedin' | 'tiktok' | 'youtube' | 'mock';

export interface ProviderCapabilities {
  metrics: {
    followers: boolean;
    impressions: boolean;
    reach: boolean;
    engagements: boolean;
    profileViews: boolean;
  };
}

export interface TokenSet {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: Date;
  scopes: string[];
}

export interface ExternalProfile {
  externalId: string;
  handle: string;
  displayName: string;
  avatarUrl?: string;
  profileUrl: string;
}

/** An account the user authorized, with the tokens that read it. */
export interface AuthorizedAccount {
  tokens: TokenSet;
  profile: ExternalProfile;
}

export interface DailyAccountMetrics {
  date: string;
  followers?: number;
  impressions?: number;
  reach?: number;
  engagements?: number;
  profileViews?: number;
}

export interface ExternalPostData {
  externalId: string;
  publishedAt: Date;
  caption?: string;
  permalink: string;
  mediaType: 'text' | 'image' | 'video' | 'carousel';
  thumbnailUrl?: string;
  metrics: {
    impressions?: number;
    reach?: number;
    likes?: number;
    comments?: number;
    shares?: number;
    saves?: number;
    views?: number;
  };
}

export interface SocialProvider {
  platform: Platform;
  capabilities: ProviderCapabilities;
  /** Least time between scheduled syncs, for networks that need more than the usual 6 h. */
  minSyncIntervalMs?: number;
  isConfigured(): boolean;
  getAuthorizationUrl(p: { state: string; redirectUri: string; codeVerifier: string }): string;
  /** Returns every account the user authorized: one login can cover several pages. */
  exchangeCode(p: {
    code: string;
    redirectUri: string;
    codeVerifier: string;
  }): Promise<AuthorizedAccount[]>;
  refreshTokens(tokens: TokenSet): Promise<TokenSet>;
  /**
   * `from` and `to` are days of the user's time zone. `to` is the day the sync started, but never
   * after the current UTC day: totals that have no history are dated on it.
   */
  fetchDailyMetrics(
    tokens: TokenSet,
    externalId: string,
    from: string,
    to: string,
  ): Promise<DailyAccountMetrics[]>;
  fetchRecentPosts(tokens: TokenSet, externalId: string, since: Date): Promise<ExternalPostData[]>;
}

export type ProviderErrorKind = 'auth' | 'temporary' | 'permanent' | 'rate_limited';

/** Error thrown by provider adapters. Services map `kind` to an application ErrorCode. */
export class ProviderError extends Error {
  readonly kind: ProviderErrorKind;
  readonly retryAfterSeconds?: number;
  readonly status?: number;

  constructor(
    kind: ProviderErrorKind,
    message: string,
    options?: { retryAfterSeconds?: number; status?: number; cause?: unknown },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'ProviderError';
    this.kind = kind;
    this.retryAfterSeconds = options?.retryAfterSeconds;
    this.status = options?.status;
  }
}
