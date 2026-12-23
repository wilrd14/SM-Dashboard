import type { Platform } from '@/modules/providers/types';

export type SocialAccountStatus = 'active' | 'needs_reauth' | 'error';

/** Social account as the UI may see it. It never carries token fields (DEVELOPER-RULES §6). */
export type SocialAccountView = {
  id: string;
  platform: Platform;
  externalId: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  profileUrl: string;
  status: SocialAccountStatus;
  lastSyncedAt: Date | null;
  lastManualSyncAt: Date | null;
  createdAt: Date;
};

/** Encrypted token columns plus what a server service needs to use them. */
export type StoredTokens = {
  accountId: string;
  userId: string;
  platform: Platform;
  externalId: string;
  handle: string;
  status: SocialAccountStatus;
  accessTokenEnc: string;
  refreshTokenEnc: string | null;
  tokenExpiresAt: Date | null;
  scopes: string[];
};

/** Encrypted token values ready to be written. */
export type EncryptedTokens = {
  accessTokenEnc: string;
  refreshTokenEnc: string | null;
  tokenExpiresAt: Date | null;
  scopes: string[];
};

/** Value of `?error=` on `/accounts` after a failed connect flow. */
export type ConnectErrorCode =
  | 'oauth_state'
  | 'not_configured'
  | 'oauth_denied'
  | 'oauth_failed'
  | 'provider_temporary'
  | 'provider_rejected'
  | 'no_accounts'
  | 'account_mismatch'
  | 'not_found';

export type ConnectOutcome<T> = { ok: true; data: T } | { ok: false; error: ConnectErrorCode };
