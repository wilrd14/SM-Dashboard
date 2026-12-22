import { syncAccount } from '@/modules/metrics/sync-service';
import { getProvider } from '@/modules/providers/registry';
import {
  ProviderError,
  type ExternalProfile,
  type Platform,
  type SocialProvider,
  type TokenSet,
} from '@/modules/providers/types';
import { getEnv } from '@/shared/config/env';
import { errorReason, logger } from '@/shared/lib/logger';

import {
  createOAuthState,
  sealOAuthState,
  verifyOAuthState,
  type OAuthStatePayload,
} from './oauth-state';
import { findAccountForUser, reconnectAccount, upsertConnectedAccount } from './repository';
import { callbackQuerySchema, exchangeResultSchema, platformSchema } from './schemas';
import { encryptTokens } from './service';
import type { ConnectOutcome } from './types';

/** Fixed redirect URI derived from APP_URL (SYSTEM-ARCHITECTURE.md §10). */
export function redirectUriFor(platform: Platform): string {
  return new URL(`/api/connect/${platform}/callback`, getEnv().APP_URL).toString();
}

function configuredProvider(rawPlatform: string): SocialProvider | undefined {
  const parsed = platformSchema.safeParse(rawPlatform);
  if (!parsed.success) {
    return undefined;
  }
  const provider = getProvider(parsed.data);
  return provider?.isConfigured() ? provider : undefined;
}

/**
 * Starts the OAuth flow: returns the network's authorization URL and the sealed cookie that
 * holds `state` and the PKCE verifier. `accountId` reconnects an existing account.
 */
export async function startConnect(input: {
  userId: string;
  platform: string;
  accountId?: string;
}): Promise<ConnectOutcome<{ authorizationUrl: string; cookieValue: string }>> {
  const provider = configuredProvider(input.platform);
  if (!provider) {
    return { ok: false, error: 'not_configured' };
  }
  if (input.accountId) {
    const account = await findAccountForUser(input.userId, input.accountId);
    if (!account || account.platform !== provider.platform) {
      return { ok: false, error: 'not_found' };
    }
  }
  const payload = createOAuthState({
    platform: provider.platform,
    userId: input.userId,
    accountId: input.accountId,
  });
  const authorizationUrl = provider.getAuthorizationUrl({
    state: payload.state,
    codeVerifier: payload.codeVerifier,
    redirectUri: redirectUriFor(provider.platform),
  });
  return { ok: true, data: { authorizationUrl, cookieValue: sealOAuthState(payload) } };
}

async function exchange(
  provider: SocialProvider,
  code: string,
  payload: OAuthStatePayload,
): Promise<{ tokens: TokenSet; profile: ExternalProfile } | undefined> {
  try {
    const result = await provider.exchangeCode({
      code,
      codeVerifier: payload.codeVerifier,
      redirectUri: redirectUriFor(provider.platform),
    });
    const parsed = exchangeResultSchema.safeParse(result);
    if (!parsed.success) {
      logger.warn('OAuth exchange returned an invalid profile', { platform: provider.platform });
      return undefined;
    }
    return parsed.data;
  } catch (error) {
    logger.warn('OAuth code exchange failed', {
      platform: provider.platform,
      userId: payload.userId,
      reason: error instanceof ProviderError ? error.message : errorReason(error),
    });
    return undefined;
  }
}

async function saveAccount(
  provider: SocialProvider,
  payload: OAuthStatePayload,
  result: { tokens: TokenSet; profile: ExternalProfile },
): Promise<ConnectOutcome<{ accountId: string }>> {
  const tokens = encryptTokens(result.tokens);
  if (!payload.accountId) {
    const accountId = await upsertConnectedAccount({
      userId: payload.userId,
      platform: provider.platform,
      profile: result.profile,
      tokens,
    });
    return { ok: true, data: { accountId } };
  }
  const account = await findAccountForUser(payload.userId, payload.accountId);
  if (!account || account.platform !== provider.platform) {
    return { ok: false, error: 'not_found' };
  }
  // Reconnecting must land on the same external account, never swap it for another one.
  if (account.externalId !== result.profile.externalId) {
    return { ok: false, error: 'account_mismatch' };
  }
  await reconnectAccount({
    userId: payload.userId,
    accountId: account.id,
    profile: result.profile,
    tokens,
  });
  return { ok: true, data: { accountId: account.id } };
}

// A failed first sync is already recorded in its sync_run; the account stays connected.
async function firstSync(accountId: string): Promise<void> {
  try {
    await syncAccount(accountId, 'connect');
  } catch (error) {
    logger.error('First sync after connecting crashed', {
      accountId,
      reason: errorReason(error),
    });
  }
}

/**
 * Finishes the OAuth flow: checks `state` against the cookie, exchanges the code and creates
 * or updates the account with encrypted tokens. Nothing is written when any check fails.
 */
export async function completeConnect(input: {
  userId: string;
  platform: string;
  query: Record<string, string>;
  cookieValue: string | undefined;
}): Promise<ConnectOutcome<{ accountId: string }>> {
  const provider = configuredProvider(input.platform);
  if (!provider) {
    return { ok: false, error: 'not_configured' };
  }
  const query = callbackQuerySchema.safeParse(input.query);
  const payload = verifyOAuthState({
    cookieValue: input.cookieValue,
    state: query.success ? query.data.state : undefined,
    platform: provider.platform,
    userId: input.userId,
  });
  if (!query.success || !payload) {
    return { ok: false, error: 'oauth_state' };
  }
  if (query.data.error || !query.data.code) {
    return { ok: false, error: 'oauth_denied' };
  }
  const result = await exchange(provider, query.data.code, payload);
  if (!result) {
    return { ok: false, error: 'oauth_failed' };
  }
  const saved = await saveAccount(provider, payload, result);
  if (saved.ok) {
    logger.info('Social account connected', {
      userId: input.userId,
      accountId: saved.data.accountId,
    });
    await firstSync(saved.data.accountId);
  }
  return saved;
}

/** `/accounts` URL the connect routes redirect to, e.g. `?connected=<id>` or `?error=<code>`. */
export function accountsUrl(params: Record<string, string>): URL {
  const url = new URL('/accounts', getEnv().APP_URL);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return url;
}
