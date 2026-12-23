import { syncAccount } from '@/modules/metrics/sync-service';
import { NoAccountsError } from '@/modules/providers/errors';
import { getProvider } from '@/modules/providers/registry';
import {
  ProviderError,
  type AuthorizedAccount,
  type Platform,
  type SocialProvider,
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
import { authorizedAccountSchema, callbackQuerySchema, platformSchema } from './schemas';
import { encryptTokens } from './service';
import type { ConnectErrorCode, ConnectOutcome } from './types';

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

/** Closed code for the screen: the text of the provider only goes to the log. */
function exchangeErrorCode(error: unknown): ConnectErrorCode {
  if (error instanceof NoAccountsError) {
    return 'no_accounts';
  }
  if (!(error instanceof ProviderError)) {
    return 'oauth_failed';
  }
  return error.kind === 'temporary' || error.kind === 'rate_limited'
    ? 'provider_temporary'
    : 'provider_rejected';
}

/** Accounts the user authorized, at least one, without the invalid ones. */
async function exchange(
  provider: SocialProvider,
  code: string,
  payload: OAuthStatePayload,
): Promise<ConnectOutcome<AuthorizedAccount[]>> {
  try {
    const authorized = await provider.exchangeCode({
      code,
      codeVerifier: payload.codeVerifier,
      redirectUri: redirectUriFor(provider.platform),
    });
    if (authorized.length === 0) {
      return { ok: false, error: 'no_accounts' };
    }
    const valid = authorized.flatMap((account) => {
      const parsed = authorizedAccountSchema.safeParse(account);
      if (!parsed.success) {
        logger.warn('OAuth exchange returned an invalid account', { platform: provider.platform });
        return [];
      }
      return [parsed.data];
    });
    return valid.length > 0 ? { ok: true, data: valid } : { ok: false, error: 'oauth_failed' };
  } catch (error) {
    logger.warn('OAuth code exchange failed', {
      platform: provider.platform,
      userId: payload.userId,
      reason: error instanceof ProviderError ? error.message : errorReason(error),
    });
    return { ok: false, error: exchangeErrorCode(error) };
  }
}

/** Saves every authorized account. One that fails is logged and does not stop the others. */
async function saveAccounts(
  platform: Platform,
  userId: string,
  authorized: AuthorizedAccount[],
): Promise<string[]> {
  const accountIds: string[] = [];
  for (const { profile, tokens } of authorized) {
    try {
      accountIds.push(
        await upsertConnectedAccount({ userId, platform, profile, tokens: encryptTokens(tokens) }),
      );
    } catch (error) {
      logger.error('Authorized account not saved', {
        platform,
        userId,
        reason: errorReason(error),
      });
    }
  }
  return accountIds;
}

/** Updates only the account being reconnected, even if the user authorized more. */
async function saveReconnected(
  platform: Platform,
  userId: string,
  accountId: string,
  authorized: AuthorizedAccount[],
): Promise<ConnectOutcome<string[]>> {
  const account = await findAccountForUser(userId, accountId);
  if (!account || account.platform !== platform) {
    return { ok: false, error: 'not_found' };
  }
  // Reconnecting must land on the same external account, never swap it for another one.
  const match = authorized.find(({ profile }) => profile.externalId === account.externalId);
  if (!match) {
    return { ok: false, error: 'account_mismatch' };
  }
  const { profile, tokens } = match;
  await reconnectAccount({ userId, accountId, profile, tokens: encryptTokens(tokens) });
  return { ok: true, data: [accountId] };
}

// A failed first sync is already recorded in its sync_run; the account stays connected. All are
// saved before the first one starts: if the request is cut off, the cron syncs the rest.
async function firstSyncs(userId: string, accountIds: string[]): Promise<void> {
  for (const accountId of accountIds) {
    logger.info('Social account connected', { userId, accountId });
    try {
      await syncAccount(accountId, 'connect');
    } catch (error) {
      logger.error('First sync after connecting crashed', {
        accountId,
        reason: errorReason(error),
      });
    }
  }
}

/**
 * Finishes the OAuth flow: checks `state` against the cookie, exchanges the code and creates
 * or updates every authorized account with its own encrypted tokens, or only the one being
 * reconnected. Nothing is written when any check fails. Answers with the first account saved.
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
  const authorized = await exchange(provider, query.data.code, payload);
  if (!authorized.ok) {
    return authorized;
  }
  const { platform } = provider;
  const saved: ConnectOutcome<string[]> = payload.accountId
    ? await saveReconnected(platform, input.userId, payload.accountId, authorized.data)
    : { ok: true, data: await saveAccounts(platform, input.userId, authorized.data) };
  if (!saved.ok) {
    return saved;
  }
  const [accountId] = saved.data;
  if (!accountId) {
    return { ok: false, error: 'oauth_failed' };
  }
  await firstSyncs(input.userId, saved.data);
  return { ok: true, data: { accountId } };
}

/** `/accounts` URL the connect routes redirect to, e.g. `?connected=<id>` or `?error=<code>`. */
export function accountsUrl(params: Record<string, string>): URL {
  const url = new URL('/accounts', getEnv().APP_URL);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return url;
}
