import { z } from 'zod';

import { getEnv } from '@/shared/config/env';

import { providerFetch } from '../http';
import { ProviderError, type SocialProvider, type TokenSet } from '../types';
import { pagedGet, parseJson } from './api';
import { accountsSchema, tokenSchema } from './schemas';

// Page-linked Instagram uses Facebook Login for Business and the instagram_* permission family:
// https://developers.facebook.com/documentation/instagram-platform/overview
// Graph API versioned login: https://developers.facebook.com/docs/graph-api/guides/versioning
import { GRAPH_VERSION } from './api';
const AUTH_URL = `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth`;
const TOKEN_URL = `https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token`;
// Long-lived user tokens are valid for 60 days and can be refreshed: https://developers.facebook.com/documentation/instagram-platform/overview#authentication-and-authorization
const SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_read_user_content',
  'read_insights',
  'instagram_basic',
  'instagram_manage_insights',
];
const pageRefreshSchema = z.object({
  userAccessToken: z.string().min(1),
  pageId: z.string().min(1),
});

function credentials(): { appId: string; appSecret: string } {
  const { META_APP_ID, META_APP_SECRET } = getEnv();
  if (!META_APP_ID || !META_APP_SECRET)
    throw new ProviderError('permanent', 'Meta is not configured');
  return { appId: META_APP_ID, appSecret: META_APP_SECRET };
}

export function isConfigured(): boolean {
  const { META_APP_ID, META_APP_SECRET } = getEnv();
  return Boolean(META_APP_ID && META_APP_SECRET);
}

export const getAuthorizationUrl: SocialProvider['getAuthorizationUrl'] = (p) => {
  const { appId } = credentials();
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: appId,
    redirect_uri: p.redirectUri,
    response_type: 'code',
    state: p.state,
    scope: SCOPES.join(','),
  }).toString();
  return url.toString();
};

async function requestToken(params: Record<string, string>): Promise<z.output<typeof tokenSchema>> {
  const { appId, appSecret } = credentials();
  const url = new URL(TOKEN_URL);
  for (const [key, value] of Object.entries({
    client_id: appId,
    client_secret: appSecret,
    ...params,
  })) {
    url.searchParams.set(key, value);
  }
  let response: Response;
  try {
    response = await providerFetch(url, { method: 'GET' });
  } catch (error) {
    if (error instanceof ProviderError) {
      const kind = /\bcode:190\b/.test(error.message)
        ? 'auth'
        : error.kind === 'auth'
          ? 'permanent'
          : error.kind;
      throw new ProviderError(kind, 'Meta token request failed', {
        status: error.status,
        retryAfterSeconds: error.retryAfterSeconds,
      });
    }
    throw error;
  }
  return parseJson(response, tokenSchema);
}

/** Exchanges the login code and upgrades it to the long-lived user token used to retrieve Pages. */
export async function exchangeUserToken(
  p: Parameters<SocialProvider['exchangeCode']>[0],
): Promise<TokenSet> {
  const shortLived = await requestToken({
    code: p.code,
    redirect_uri: p.redirectUri,
  });
  const longLived = await requestToken({
    grant_type: 'fb_exchange_token',
    fb_exchange_token: shortLived.access_token,
  });
  return {
    accessToken: longLived.access_token,
    expiresAt: longLived.expires_in
      ? new Date(Date.now() + longLived.expires_in * 1000)
      : undefined,
    scopes: longLived.scope?.split(/[\s,]+/).filter(Boolean) ?? [],
  };
}

export function makePageRefreshToken(userAccessToken: string, pageId: string): string {
  return JSON.stringify({ userAccessToken, pageId });
}

function parsePageRefreshToken(value: string) {
  try {
    const parsed = pageRefreshSchema.safeParse(JSON.parse(value));
    if (parsed.success) return parsed.data;
  } catch {
    // Existing connections without this provider's refresh data need a fresh login.
  }
  throw new ProviderError('auth', 'Meta connection needs to be renewed');
}

/** Refresh the 60-day user token, then retrieve the matching Page's own token. */
export async function refreshTokens(tokens: TokenSet): Promise<TokenSet> {
  if (!tokens.refreshToken) throw new ProviderError('auth', 'Meta connection needs to be renewed');
  const saved = parsePageRefreshToken(tokens.refreshToken);
  const refreshed = await requestToken({
    grant_type: 'fb_exchange_token',
    fb_exchange_token: saved.userAccessToken,
  });
  const pages = await pagedGet(
    'me/accounts',
    { fields: 'id,access_token' },
    refreshed.access_token,
    accountsSchema,
  );
  const page = pages.flatMap(({ data }) => data).find(({ id }) => id === saved.pageId);
  if (!page?.access_token) throw new ProviderError('auth', 'Meta Page is no longer available');
  return {
    accessToken: page.access_token,
    refreshToken: makePageRefreshToken(refreshed.access_token, page.id),
    scopes: refreshed.scope?.split(/[\s,]+/).filter(Boolean) ?? tokens.scopes,
  };
}
