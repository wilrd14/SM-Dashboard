import { createHash } from 'node:crypto';

import { getEnv } from '@/shared/config/env';

import { providerFetch } from '../http';
import { ProviderError, type SocialProvider, type TokenSet } from '../types';
import { kindForOAuthCode, OAUTH_KNOWN_CODES, parseJsonBody, validateSchema } from './api';
import { oauthErrorSchema, tokenSchema } from './schemas';

// Authorization and token endpoints:
// Desktop (PKCE required, hex S256): https://developers.tiktok.com/doc/login-kit-desktop/
// Web (HTTPS, state + client_secret): https://developers.tiktok.com/doc/login-kit-web/
// Token management: https://developers.tiktok.com/doc/oauth-user-access-token-management/
const AUTHORIZATION_URL = 'https://www.tiktok.com/v2/auth/authorize/';
const TOKEN_URL = 'https://open.tiktokapis.com/v2/oauth/token/';

// Read-only scopes configured for the app (no Content Posting API scopes).
const SCOPES = ['user.info.basic', 'user.info.profile', 'user.info.stats', 'video.list'];

function credentials(): { client_key: string; client_secret: string } {
  const { TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET } = getEnv();
  if (!TIKTOK_CLIENT_KEY || !TIKTOK_CLIENT_SECRET) {
    throw new ProviderError('permanent', 'TikTok is not configured');
  }
  return { client_key: TIKTOK_CLIENT_KEY, client_secret: TIKTOK_CLIENT_SECRET };
}

export function isConfigured(): boolean {
  const { TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET } = getEnv();
  return Boolean(TIKTOK_CLIENT_KEY && TIKTOK_CLIENT_SECRET);
}

/**
 * Local callbacks use TikTok's Desktop app type, where PKCE is mandatory and `code_challenge`
 * must be lowercase hex SHA-256 (not base64url). Web docs do not mention PKCE, so HTTPS web
 * callbacks omit it to avoid rejections on Web app registrations.
 */
function isDesktopRedirect(redirectUri: string): boolean {
  const { hostname } = new URL(redirectUri);
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

export const getAuthorizationUrl: SocialProvider['getAuthorizationUrl'] = (p) => {
  const params = new URLSearchParams({
    client_key: credentials().client_key,
    redirect_uri: p.redirectUri,
    response_type: 'code',
    scope: SCOPES.join(','),
    state: p.state,
  });
  if (isDesktopRedirect(p.redirectUri)) {
    params.set('code_challenge', createHash('sha256').update(p.codeVerifier).digest('hex'));
    params.set('code_challenge_method', 'S256');
  }
  return `${AUTHORIZATION_URL}?${params}`;
};

function parseScopes(raw?: string): string[] {
  if (!raw) {
    return [];
  }
  return raw
    .split(',')
    .map((scope) => scope.trim())
    .filter(Boolean);
}

function throwIfOAuthBodyError(body: unknown, status: number): void {
  const parsed = oauthErrorSchema.safeParse(body);
  if (!parsed.success) {
    return;
  }
  const code = parsed.data.error;
  const known = OAUTH_KNOWN_CODES.has(code);
  const message = known ? `HTTP ${status} error:${code}` : `HTTP ${status}`;
  throw new ProviderError(known ? kindForOAuthCode(code) : 'permanent', message, { status });
}

function mapOAuthHttpError(error: unknown): unknown {
  if (!(error instanceof ProviderError) || !error.status) {
    return error;
  }
  const codeMatch = /\berror:([a-z_]+)\b/.exec(error.message);
  const code = codeMatch?.[1];
  // Only invalid_grant is fixed by reconnecting; a 401 here means wrong app credentials.
  const kind = code && OAUTH_KNOWN_CODES.has(code) ? kindForOAuthCode(code) : undefined;
  const fallback = error.kind === 'auth' ? 'permanent' : error.kind;
  return new ProviderError(kind ?? fallback, error.message, {
    status: error.status,
    retryAfterSeconds: error.retryAfterSeconds,
  });
}

async function requestTokens(params: Record<string, string>): Promise<TokenSet> {
  const body = new URLSearchParams({ ...credentials(), ...params });
  let response: Response;
  try {
    response = await providerFetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
    });
  } catch (error) {
    throw mapOAuthHttpError(error);
  }
  const json = await parseJsonBody(response);
  throwIfOAuthBodyError(json, response.status);
  const token = validateSchema(json, tokenSchema);
  return {
    accessToken: token.access_token,
    refreshToken: token.refresh_token,
    expiresAt: new Date(Date.now() + token.expires_in * 1000),
    scopes: parseScopes(token.scope),
  };
}

/** Exchanges the authorization code and verifies every requested scope was granted. */
export async function exchangeCodeForTokens(
  p: Parameters<SocialProvider['exchangeCode']>[0],
): Promise<TokenSet> {
  const tokens = await requestTokens({
    grant_type: 'authorization_code',
    code: p.code,
    redirect_uri: p.redirectUri,
    ...(isDesktopRedirect(p.redirectUri) ? { code_verifier: p.codeVerifier } : {}),
  });
  const missing = SCOPES.filter((scope) => !tokens.scopes.includes(scope));
  if (missing.length > 0) {
    throw new ProviderError('auth', `TikTok permissions not granted: ${missing.join(', ')}`);
  }
  if (!tokens.refreshToken) {
    throw new ProviderError('auth', 'TikTok did not return a refresh token');
  }
  return tokens;
}

/**
 * TikTok rotates refresh tokens on every refresh and invalidates the previous one, so the new
 * token is always stored and its absence forces reconnection instead of keeping a dead token.
 */
export async function refreshTokens(tokens: TokenSet): Promise<TokenSet> {
  if (!tokens.refreshToken) {
    throw new ProviderError('auth', 'There is no refresh token');
  }
  const refreshed = await requestTokens({
    grant_type: 'refresh_token',
    refresh_token: tokens.refreshToken,
  });
  if (!refreshed.refreshToken) {
    throw new ProviderError('auth', 'TikTok did not return a refresh token');
  }
  return {
    ...refreshed,
    refreshToken: refreshed.refreshToken,
    scopes: refreshed.scopes.length > 0 ? refreshed.scopes : tokens.scopes,
  };
}
