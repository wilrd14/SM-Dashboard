import { randomBytes } from 'node:crypto';

import type { Platform } from '@/modules/providers/types';
import { constantTimeEqual } from '@/shared/lib/constant-time';
import { decryptSecret, encryptSecret } from '@/shared/lib/crypto';
import { logger } from '@/shared/lib/logger';

import { oauthStatePayloadSchema } from './schemas';

/** Cookie name from SYSTEM-ARCHITECTURE.md §8.2. */
export const OAUTH_STATE_COOKIE = 'oauth_state';
/** The state cookie lives 10 minutes (SYSTEM-ARCHITECTURE.md §10). */
export const OAUTH_STATE_TTL_SECONDS = 600;
/** Both connect routes live under this path, so the cookie is sent to nothing else. */
export const OAUTH_STATE_COOKIE_PATH = '/api/connect';

export type OAuthStatePayload = {
  v: 1;
  state: string;
  codeVerifier: string;
  platform: Platform;
  userId: string;
  accountId?: string;
  exp: number;
};

/** Random 32-byte value, base64url: used for `state` and for the PKCE `code_verifier`. */
export function randomToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Builds a fresh payload for one connect attempt. */
export function createOAuthState(input: {
  platform: Platform;
  userId: string;
  accountId?: string;
  now?: Date;
}): OAuthStatePayload {
  const now = input.now ?? new Date();
  return {
    v: 1,
    state: randomToken(),
    codeVerifier: randomToken(),
    platform: input.platform,
    userId: input.userId,
    ...(input.accountId ? { accountId: input.accountId } : {}),
    exp: now.getTime() + OAUTH_STATE_TTL_SECONDS * 1000,
  };
}

/**
 * Seals the payload with AES-256-GCM (`shared/lib/crypto.ts`). GCM authenticates the value,
 * so any change is rejected (signed), and it also keeps the PKCE verifier unreadable.
 */
export function sealOAuthState(payload: OAuthStatePayload): string {
  return encryptSecret(JSON.stringify(payload));
}

function unseal(cookieValue: string): OAuthStatePayload | undefined {
  try {
    const parsed = oauthStatePayloadSchema.safeParse(JSON.parse(decryptSecret(cookieValue)));
    return parsed.success ? parsed.data : undefined;
  } catch (error) {
    logger.warn('OAuth state cookie could not be opened', { reason: (error as Error).message });
    return undefined;
  }
}

/**
 * Opens the cookie and checks it belongs to this callback: same platform, same user, not
 * expired and the same `state` the network sent back (constant-time compare).
 */
export function verifyOAuthState(input: {
  cookieValue: string | undefined;
  state: string | undefined;
  platform: Platform;
  userId: string;
  now?: Date;
}): OAuthStatePayload | undefined {
  if (!input.cookieValue || !input.state) {
    return undefined;
  }
  const payload = unseal(input.cookieValue);
  if (!payload) {
    return undefined;
  }
  const now = (input.now ?? new Date()).getTime();
  const matches =
    payload.platform === input.platform &&
    payload.userId === input.userId &&
    payload.exp > now &&
    constantTimeEqual(payload.state, input.state);
  return matches ? payload : undefined;
}

/** httpOnly cookie, `Lax` so the network's top-level redirect back to the callback sends it. */
export function oauthStateCookieOptions(appUrl: string) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: appUrl.startsWith('https://'),
    path: OAUTH_STATE_COOKIE_PATH,
    maxAge: OAUTH_STATE_TTL_SECONDS,
  };
}
