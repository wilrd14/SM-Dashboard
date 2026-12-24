import { createHash } from 'node:crypto';

import { getEnv } from '@/shared/config/env';

import { providerFetch } from '../http';
import { ProviderError, type SocialProvider, type TokenSet } from '../types';
import { parseJson } from './api';
import { tokenSchema } from './schemas';

// Endpoints and parameters:
// https://docs.x.com/fundamentals/authentication/oauth-2-0/user-access-token
const AUTHORIZATION_URL = 'https://x.com/i/oauth2/authorize';
const TOKEN_URL = 'https://api.x.com/2/oauth2/token';

// Read-only: https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code#scopes
const READ_SCOPES = ['tweet.read', 'users.read'];
// Without `offline.access` X sends no refresh token, and the access token lasts 2 hours.
const SCOPES = [...READ_SCOPES, 'offline.access'];

function credentials(): { clientId: string; clientSecret: string } {
  const { X_CLIENT_ID, X_CLIENT_SECRET } = getEnv();
  if (!X_CLIENT_ID || !X_CLIENT_SECRET) {
    throw new ProviderError('permanent', 'X is not configured');
  }
  return { clientId: X_CLIENT_ID, clientSecret: X_CLIENT_SECRET };
}

export function isConfigured(): boolean {
  const { X_CLIENT_ID, X_CLIENT_SECRET } = getEnv();
  return Boolean(X_CLIENT_ID && X_CLIENT_SECRET);
}

export const getAuthorizationUrl: SocialProvider['getAuthorizationUrl'] = (p) => {
  const params = new URLSearchParams({
    client_id: credentials().clientId,
    redirect_uri: p.redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    state: p.state,
    code_challenge: createHash('sha256').update(p.codeVerifier).digest('base64url'),
    code_challenge_method: 'S256',
  });
  return `${AUTHORIZATION_URL}?${params}`;
};

/** `rejected` are the error codes that mean the user has to connect again. */
async function requestTokens(
  params: Record<string, string>,
  rejected: string[],
): Promise<TokenSet> {
  const { clientId, clientSecret } = credentials();
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  let response: Response;
  try {
    response = await providerFetch(TOKEN_URL, {
      method: 'POST',
      headers: { authorization: `Basic ${basic}` },
      body: new URLSearchParams(params),
    });
  } catch (error) {
    if (!(error instanceof ProviderError) || !error.status) {
      throw error;
    }
    const { kind, message, status, retryAfterSeconds } = error;
    // Any other 401 or 403 here means wrong app credentials, which reconnecting does not fix.
    const fallback = kind === 'auth' ? 'permanent' : kind;
    // A 5xx or a 429 can carry the same codes, but it passes on its own.
    const isRejected =
      (kind === 'auth' || kind === 'permanent') &&
      rejected.some((code) => message.includes(`error:${code}`));
    throw new ProviderError(isRejected ? 'auth' : fallback, message, { status, retryAfterSeconds });
  }
  const token = await parseJson(response, tokenSchema);
  return {
    accessToken: token.access_token,
    refreshToken: token.refresh_token,
    expiresAt: new Date(Date.now() + token.expires_in * 1000),
    scopes: token.scope?.split(' ') ?? [],
  };
}

/** Exchanges the code and checks that the granted permissions are enough to sync. */
export async function exchangeCodeForTokens(
  p: Parameters<SocialProvider['exchangeCode']>[0],
): Promise<TokenSet> {
  const tokens = await requestTokens(
    {
      grant_type: 'authorization_code',
      code: p.code,
      code_verifier: p.codeVerifier,
      redirect_uri: p.redirectUri,
    },
    ['invalid_grant'],
  );
  const missing = READ_SCOPES.filter((scope) => !tokens.scopes.includes(scope));
  if (missing.length > 0) {
    throw new ProviderError('auth', `X permissions not granted: ${missing.join(', ')}`);
  }
  if (!tokens.refreshToken) {
    throw new ProviderError('auth', 'X did not return a refresh token');
  }
  return tokens;
}

/**
 * Refresh tokens are single-use, so the new one replaces the old. X does not document the error
 * of a rejected one; the only variable part of this request is the token, so `invalid_request`
 * means the same as `invalid_grant`:
 * https://docs.x.com/fundamentals/authentication/oauth-2-0/oauth-1-0a-token-exchange#refresh-access-tokens
 */
export async function refreshTokens(tokens: TokenSet): Promise<TokenSet> {
  if (!tokens.refreshToken) {
    throw new ProviderError('auth', 'There is no refresh token');
  }
  const refreshed = await requestTokens(
    { grant_type: 'refresh_token', refresh_token: tokens.refreshToken },
    ['invalid_grant', 'invalid_request'],
  );
  return {
    ...refreshed,
    refreshToken: refreshed.refreshToken ?? tokens.refreshToken,
    scopes: refreshed.scopes.length > 0 ? refreshed.scopes : tokens.scopes,
  };
}
