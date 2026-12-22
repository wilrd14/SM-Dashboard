import { getEnv } from '@/shared/config/env';

import { providerFetch } from '../http';
import { ProviderError, type SocialProvider, type TokenSet } from '../types';
import { parseJson } from './api';
import { tokenSchema } from './schemas';

// Endpoints and parameters: https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow
// Refresh: https://learn.microsoft.com/en-us/linkedin/shared/authentication/programmatic-refresh-tokens
// PKCE is documented only for native clients, with another endpoint, so it is not sent here:
// https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow-native
const AUTHORIZATION_URL = 'https://www.linkedin.com/oauth/v2/authorization';
const TOKEN_URL = 'https://www.linkedin.com/oauth/v2/accessToken';

// The API offers no read-only scope for pages and analytics, so rw_organization_admin is requested,
// but this adapter only reads;
// r_organization_social reads the organization's posts.
// https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-access-control-by-role
// https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api
// https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access
export const SCOPES = ['rw_organization_admin', 'r_organization_social'];

function credentials(): { client_id: string; client_secret: string } {
  const { LINKEDIN_CLIENT_ID, LINKEDIN_CLIENT_SECRET } = getEnv();
  if (!LINKEDIN_CLIENT_ID || !LINKEDIN_CLIENT_SECRET) {
    throw new ProviderError('permanent', 'LinkedIn is not configured');
  }
  return { client_id: LINKEDIN_CLIENT_ID, client_secret: LINKEDIN_CLIENT_SECRET };
}

export function isConfigured(): boolean {
  const { LINKEDIN_CLIENT_ID, LINKEDIN_CLIENT_SECRET } = getEnv();
  return Boolean(LINKEDIN_CLIENT_ID && LINKEDIN_CLIENT_SECRET);
}

export const getAuthorizationUrl: SocialProvider['getAuthorizationUrl'] = (p) => {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: credentials().client_id,
    redirect_uri: p.redirectUri,
    state: p.state,
    scope: SCOPES.join(' '),
  });
  return `${AUTHORIZATION_URL}?${params}`;
};

/**
 * On the token endpoint a 401 means wrong app credentials or a used code, and
 * invalid_redirect_uri means a wrong app setting: none is fixed by reconnecting the account.
 * A 400 invalid_request on a refresh is an invalid, expired or revoked refresh token.
 */
function tokenErrorKind(
  error: ProviderError,
  grant: 'authorization_code' | 'refresh_token',
): ProviderError['kind'] {
  const { kind, message, status } = error;
  if (kind !== 'auth' && !(grant === 'refresh_token' && status === 400)) {
    return kind;
  }
  if (
    grant === 'refresh_token' &&
    status === 400 &&
    /\berror:(invalid_request|invalid_grant)\b/.test(message)
  ) {
    return 'auth';
  }
  return 'permanent';
}

async function requestTokens(
  grant: 'authorization_code' | 'refresh_token',
  params: Record<string, string>,
): Promise<TokenSet> {
  const body = new URLSearchParams({ ...credentials(), grant_type: grant, ...params });
  let response: Response;
  try {
    response = await providerFetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
    });
  } catch (error) {
    if (!(error instanceof ProviderError) || !error.status) {
      throw error;
    }
    const { message, status, retryAfterSeconds } = error;
    throw new ProviderError(tokenErrorKind(error, grant), message, {
      status,
      retryAfterSeconds,
    });
  }
  const token = await parseJson(response, tokenSchema);
  return {
    accessToken: token.access_token,
    refreshToken: token.refresh_token,
    expiresAt:
      token.expires_in === undefined ? undefined : new Date(Date.now() + token.expires_in * 1000),
    scopes: token.scope?.split(/[\s,]+/).filter(Boolean) ?? [],
  };
}

export async function exchangeCodeForTokens(
  p: Parameters<SocialProvider['exchangeCode']>[0],
): Promise<TokenSet> {
  const tokens = await requestTokens('authorization_code', {
    code: p.code,
    redirect_uri: p.redirectUri,
  });
  const missing =
    tokens.scopes.length > 0 ? SCOPES.filter((scope) => !tokens.scopes.includes(scope)) : [];
  if (missing.length > 0) {
    throw new ProviderError('auth', `LinkedIn permissions not granted: ${missing.join(', ')}`);
  }
  return { ...tokens, scopes: tokens.scopes.length > 0 ? tokens.scopes : SCOPES };
}

export async function refreshTokens(tokens: TokenSet): Promise<TokenSet> {
  // Without a refresh token the only way to get a new access token is to authorize again.
  if (!tokens.refreshToken) {
    throw new ProviderError('auth', 'There is no refresh token');
  }
  const refreshed = await requestTokens('refresh_token', { refresh_token: tokens.refreshToken });
  return {
    ...refreshed,
    refreshToken: refreshed.refreshToken ?? tokens.refreshToken,
    scopes: refreshed.scopes.length > 0 ? refreshed.scopes : tokens.scopes,
  };
}
