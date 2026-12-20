import { notify } from '@/modules/notifications/service';
import { getProvider } from '@/modules/providers/registry';
import { ProviderError, type Platform, type TokenSet } from '@/modules/providers/types';
import { decryptSecret, encryptSecret } from '@/shared/lib/crypto';
import { appError, type ErrorCode } from '@/shared/lib/errors';
import { es } from '@/shared/lib/i18n/es';
import { logger } from '@/shared/lib/logger';
import { err, ok, type Result } from '@/shared/lib/result';

import {
  deleteAccountForUser,
  getTokensForAccount,
  listAccountsForUser,
  saveRefreshedTokens,
  setNeedsReauth,
} from './repository';
import type { EncryptedTokens, SocialAccountView, StoredTokens } from './types';

/** Tokens are refreshed when they expire in less than 5 minutes (T-012). */
export const REFRESH_MARGIN_MS = 5 * 60 * 1000;

const ACCOUNTS_LINK = '/accounts';

// shortcut: es.ts is outside T-012's allowed zones, so this notification text lives here
// until T-013 or the orchestrator moves it.
function needsReauthMessage(platform: Platform, handle: string): string {
  return `La cuenta ${handle} de ${es.platforms[platform]} requiere reconexión.`;
}

/** Lists the user's social accounts without any token field. */
export async function listAccounts(userId: string): Promise<SocialAccountView[]> {
  return listAccountsForUser(userId);
}

/** Encrypts a token set for storage (AES-256-GCM, RNF-01). */
export function encryptTokens(tokens: TokenSet): EncryptedTokens {
  return {
    accessTokenEnc: encryptSecret(tokens.accessToken),
    refreshTokenEnc: tokens.refreshToken ? encryptSecret(tokens.refreshToken) : null,
    tokenExpiresAt: tokens.expiresAt ?? null,
    scopes: tokens.scopes,
  };
}

function decryptTokens(row: StoredTokens): TokenSet {
  return {
    accessToken: decryptSecret(row.accessTokenEnc),
    ...(row.refreshTokenEnc ? { refreshToken: decryptSecret(row.refreshTokenEnc) } : {}),
    ...(row.tokenExpiresAt ? { expiresAt: row.tokenExpiresAt } : {}),
    scopes: row.scopes,
  };
}

/** Maps a provider error kind to the application error code (SYSTEM-ARCHITECTURE.md §8.4). */
export function providerErrorCode(error: ProviderError): ErrorCode {
  switch (error.kind) {
    case 'auth':
      return 'PROVIDER_AUTH';
    case 'rate_limited':
      return 'RATE_LIMITED';
    case 'temporary':
      return 'PROVIDER_TEMPORARY';
    default:
      return 'PROVIDER_PERMANENT';
  }
}

/**
 * Disconnects an account of the user (RF-03): its tokens, metrics and synced posts are
 * deleted. Another user's account answers `NOT_FOUND`.
 */
export async function disconnectAccount(userId: string, accountId: string): Promise<Result<void>> {
  const deleted = await deleteAccountForUser(userId, accountId);
  if (!deleted) {
    return err(appError('NOT_FOUND', 'Account not found'));
  }
  logger.info('Social account disconnected', { userId, accountId });
  return ok(undefined);
}

/**
 * Marks the account as needing reauthentication and notifies its owner (RF-13). The
 * notification is created only when the status actually changes.
 */
export async function markNeedsReauth(accountId: string, reason: string): Promise<Result<void>> {
  const account = await getTokensForAccount(accountId);
  if (!account) {
    return err(appError('NOT_FOUND', 'Account not found'));
  }
  const changed = await setNeedsReauth(accountId);
  logger.warn('Social account needs reauthentication', {
    accountId,
    userId: account.userId,
    reason,
  });
  if (changed) {
    await notify(
      account.userId,
      'account_needs_reauth',
      needsReauthMessage(account.platform, account.handle),
      ACCOUNTS_LINK,
    );
  }
  return ok(undefined);
}

function needsRefresh(tokens: TokenSet, now: Date): boolean {
  return (
    tokens.expiresAt !== undefined && tokens.expiresAt.getTime() - now.getTime() < REFRESH_MARGIN_MS
  );
}

async function refreshFailed(accountId: string, error: unknown): Promise<Result<TokenSet>> {
  if (error instanceof ProviderError) {
    if (error.kind === 'auth') {
      await markNeedsReauth(accountId, error.message);
    } else {
      logger.warn('Token refresh failed', { accountId, kind: error.kind, reason: error.message });
    }
    return err(appError(providerErrorCode(error), 'Token refresh failed'));
  }
  logger.error('Unexpected token refresh failure', {
    accountId,
    reason: (error as Error).message,
  });
  return err(appError('INTERNAL', 'Token refresh failed'));
}

/**
 * Returns usable tokens for an account, refreshing them when they expire in less than
 * 5 minutes. A refresh rejected with `auth` moves the account to `needs_reauth`.
 */
export async function getValidTokens(
  accountId: string,
  now: Date = new Date(),
): Promise<Result<TokenSet>> {
  const stored = await getTokensForAccount(accountId);
  if (!stored) {
    return err(appError('NOT_FOUND', 'Account not found'));
  }
  const provider = getProvider(stored.platform);
  if (!provider?.isConfigured()) {
    return err(appError('PROVIDER_PERMANENT', 'Platform is not configured'));
  }
  const tokens = decryptTokens(stored);
  if (!needsRefresh(tokens, now)) {
    return ok(tokens);
  }
  try {
    const refreshed = await provider.refreshTokens(tokens);
    const merged: TokenSet = {
      ...refreshed,
      refreshToken: refreshed.refreshToken ?? tokens.refreshToken,
    };
    await saveRefreshedTokens(accountId, encryptTokens(merged));
    return ok(merged);
  } catch (error) {
    return refreshFailed(accountId, error);
  }
}
