import { createHash } from 'node:crypto';

import { z } from 'zod';

import { getEnv } from '@/shared/config/env';

import { providerFetch } from '../http';
import { ProviderError, type SocialProvider, type TokenSet } from '../types';
import { parseJson } from './api';

// Endpoints and parameters: https://developers.google.com/identity/protocols/oauth2/web-server
// PKCE: https://developers.google.com/identity/protocols/oauth2/native-app#create-code-challenge
const AUTHORIZATION_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

// Read-only. reports.query needs both: https://developers.google.com/youtube/analytics/reference/reports/query
const SCOPE_PREFIX = 'https://www.googleapis.com/auth/';
const SCOPES = [`${SCOPE_PREFIX}youtube.readonly`, `${SCOPE_PREFIX}yt-analytics.readonly`];

const tokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive(),
  refresh_token: z.string().min(1).optional(),
  scope: z.string().optional(),
});

function credentials(): { client_id: string; client_secret: string } {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = getEnv();
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
    throw new ProviderError('permanent', 'YouTube is not configured');
  }
  return { client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET };
}

export function isConfigured(): boolean {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = getEnv();
  return Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET);
}

export const getAuthorizationUrl: SocialProvider['getAuthorizationUrl'] = (p) => {
  const params = new URLSearchParams({
    client_id: credentials().client_id,
    redirect_uri: p.redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    state: p.state,
    access_type: 'offline',
    // Without it Google sends the refresh token only the first time, not when reconnecting.
    prompt: 'consent',
    code_challenge: createHash('sha256').update(p.codeVerifier).digest('base64url'),
    code_challenge_method: 'S256',
  });
  return `${AUTHORIZATION_URL}?${params}`;
};

async function requestTokens(params: Record<string, string>): Promise<TokenSet> {
  const body = new URLSearchParams({ ...credentials(), ...params });
  let response: Response;
  try {
    response = await providerFetch(TOKEN_URL, { method: 'POST', body });
  } catch (error) {
    if (!(error instanceof ProviderError) || !error.status) {
      throw error;
    }
    const { kind, message, status, retryAfterSeconds } = error;
    // Only invalid_grant is fixed by reconnecting; a 401 here means wrong app credentials.
    const fallback = kind === 'auth' ? 'permanent' : kind;
    throw new ProviderError(message.includes('error:invalid_grant') ? 'auth' : fallback, message, {
      status,
      retryAfterSeconds,
      cause: error,
    });
  }
  const token = await parseJson(response, tokenSchema);
  return {
    accessToken: token.access_token,
    refreshToken: token.refresh_token,
    expiresAt: new Date(Date.now() + token.expires_in * 1000),
    scopes: token.scope?.split(' ') ?? [],
  };
}

/** Exchanges the code. The user can untick permissions, so the granted ones are checked. */
export async function exchangeCodeForTokens(
  p: Parameters<SocialProvider['exchangeCode']>[0],
): Promise<TokenSet> {
  const tokens = await requestTokens({
    grant_type: 'authorization_code',
    code: p.code,
    code_verifier: p.codeVerifier,
    redirect_uri: p.redirectUri,
  });
  const missing = SCOPES.filter((scope) => !tokens.scopes.includes(scope));
  if (missing.length > 0) {
    const names = missing.map((scope) => scope.slice(SCOPE_PREFIX.length)).join(', ');
    throw new ProviderError('auth', `Google permissions not granted: ${names}`);
  }
  if (!tokens.refreshToken) {
    throw new ProviderError('auth', 'Google did not return a refresh token');
  }
  return tokens;
}

export async function refreshTokens(tokens: TokenSet): Promise<TokenSet> {
  if (!tokens.refreshToken) {
    throw new ProviderError('auth', 'There is no refresh token');
  }
  const refreshed = await requestTokens({
    grant_type: 'refresh_token',
    refresh_token: tokens.refreshToken,
  });
  return {
    ...refreshed,
    // Google does not send a new refresh token when refreshing.
    refreshToken: refreshed.refreshToken ?? tokens.refreshToken,
    scopes: refreshed.scopes.length > 0 ? refreshed.scopes : tokens.scopes,
  };
}
