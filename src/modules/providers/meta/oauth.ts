import { z } from 'zod';

import { getEnv } from '@/shared/config/env';

import { ProviderError, type SocialProvider, type TokenSet } from '../types';
import { GRAPH_VERSION, metaFetch, pagedGet, parseJson } from './api';
import { accountsSchema, permissionsSchema, tokenSchema } from './schemas';

// Login dialog and code exchange: https://developers.facebook.com/docs/facebook-login/guides/advanced/manual-flow/
const AUTH_URL = `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth`;
const TOKEN_URL = `https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token`;
// Page-linked Instagram uses Facebook Login and the instagram_* permission family:
// https://developers.facebook.com/documentation/instagram-platform/overview
const SCOPES = {
  facebook: [
    'pages_show_list',
    'pages_read_engagement',
    'pages_read_user_content',
    'read_insights',
  ],
  instagram: [
    'pages_show_list',
    'pages_read_engagement',
    'instagram_basic',
    'instagram_manage_insights',
  ],
};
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
    scope: [...new Set([...SCOPES.facebook, ...SCOPES.instagram])].join(','),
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
  return parseJson(await metaFetch(url), tokenSchema);
}

/** Permissions the user granted. Fails when one that the network needs is missing. */
async function fetchGrantedScopes(
  userAccessToken: string,
  platform: keyof typeof SCOPES,
): Promise<string[]> {
  // The token answer does not list them: https://developers.facebook.com/docs/graph-api/reference/user/permissions/
  const lists = await pagedGet('me/permissions', {}, userAccessToken, permissionsSchema);
  const granted = lists
    .flatMap(({ data }) => data)
    .filter(({ status }) => status === 'granted')
    .map(({ permission }) => permission);
  const missing = SCOPES[platform].filter((scope) => !granted.includes(scope));
  if (missing.length > 0) {
    throw new ProviderError('auth', `Meta permissions not granted: ${missing.join(', ')}`);
  }
  return granted;
}

// Long-lived user tokens last 60 days and can be refreshed: https://developers.facebook.com/documentation/instagram-platform/overview#authentication-and-authorization
/** Exchanges the login code and upgrades it to the long-lived user token used to retrieve Pages. */
export async function exchangeUserToken(
  p: Parameters<SocialProvider['exchangeCode']>[0],
  platform: keyof typeof SCOPES,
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
    scopes: await fetchGrantedScopes(longLived.access_token, platform),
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
    scopes: tokens.scopes,
  };
}
