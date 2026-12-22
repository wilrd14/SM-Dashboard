import { and, asc, eq, ne, sql } from 'drizzle-orm';

import { db } from '@/db/client';
import { socialAccount } from '@/db/schema';
import type { ExternalProfile, Platform } from '@/modules/providers/types';

import type { EncryptedTokens, SocialAccountView, StoredTokens } from './types';

// Explicit column list: token columns are never selected here, so the UI cannot receive them.
const viewColumns = {
  id: socialAccount.id,
  platform: socialAccount.platform,
  externalId: socialAccount.externalId,
  handle: socialAccount.handle,
  displayName: socialAccount.displayName,
  avatarUrl: socialAccount.avatarUrl,
  profileUrl: socialAccount.profileUrl,
  status: socialAccount.status,
  lastSyncedAt: socialAccount.lastSyncedAt,
  lastManualSyncAt: socialAccount.lastManualSyncAt,
  createdAt: socialAccount.createdAt,
};

function profileValues(profile: ExternalProfile) {
  return {
    handle: profile.handle,
    displayName: profile.displayName,
    avatarUrl: profile.avatarUrl ?? null,
    profileUrl: profile.profileUrl,
  };
}

export async function listAccountsForUser(userId: string): Promise<SocialAccountView[]> {
  return db
    .select(viewColumns)
    .from(socialAccount)
    .where(eq(socialAccount.userId, userId))
    .orderBy(asc(socialAccount.platform), asc(socialAccount.handle));
}

export async function findAccountForUser(
  userId: string,
  accountId: string,
): Promise<SocialAccountView | undefined> {
  const [row] = await db
    .select(viewColumns)
    .from(socialAccount)
    .where(and(eq(socialAccount.id, accountId), eq(socialAccount.userId, userId)));
  return row;
}

/**
 * Creates the account or updates the existing `(user_id, platform, external_id)` row, so
 * connecting the same external account twice never duplicates it. The account goes back to
 * `active`. A missing refresh token keeps the stored one: some networks only send it once.
 */
export async function upsertConnectedAccount(input: {
  userId: string;
  platform: Platform;
  profile: ExternalProfile;
  tokens: EncryptedTokens;
}): Promise<string> {
  const values = { ...profileValues(input.profile), ...input.tokens, status: 'active' as const };
  const [row] = await db
    .insert(socialAccount)
    .values({
      userId: input.userId,
      platform: input.platform,
      externalId: input.profile.externalId,
      ...values,
    })
    .onConflictDoUpdate({
      target: [socialAccount.userId, socialAccount.platform, socialAccount.externalId],
      set: {
        ...values,
        refreshTokenEnc: sql`coalesce(excluded.refresh_token_enc, ${socialAccount.refreshTokenEnc})`,
        updatedAt: new Date(),
      },
    })
    .returning({ id: socialAccount.id });
  if (!row) {
    throw new Error('Social account upsert returned no row');
  }
  return row.id;
}

/** Stores new tokens on an account being reconnected and sets it back to `active`. */
export async function reconnectAccount(input: {
  userId: string;
  accountId: string;
  profile: ExternalProfile;
  tokens: EncryptedTokens;
}): Promise<boolean> {
  const { refreshTokenEnc, ...tokens } = input.tokens;
  const updated = await db
    .update(socialAccount)
    .set({
      ...profileValues(input.profile),
      ...tokens,
      ...(refreshTokenEnc ? { refreshTokenEnc } : {}),
      status: 'active',
      updatedAt: new Date(),
    })
    .where(and(eq(socialAccount.id, input.accountId), eq(socialAccount.userId, input.userId)))
    .returning({ id: socialAccount.id });
  return updated.length > 0;
}

/**
 * Deletes the account and, through `on delete cascade`, its tokens, daily metrics, synced
 * posts with their snapshots and sync runs (SYSTEM-ARCHITECTURE.md §7). Returns false when
 * the account does not exist or belongs to someone else.
 */
export async function deleteAccountForUser(userId: string, accountId: string): Promise<boolean> {
  const deleted = await db
    .delete(socialAccount)
    .where(and(eq(socialAccount.id, accountId), eq(socialAccount.userId, userId)))
    .returning({ id: socialAccount.id });
  return deleted.length > 0;
}

/**
 * The only function that reads the encrypted token columns. It takes the account id alone
 * because the scheduled sync (T-014) runs without a signed-in user; callers acting for a
 * user must check ownership first.
 */
export async function getTokensForAccount(accountId: string): Promise<StoredTokens | undefined> {
  const [row] = await db
    .select({
      accountId: socialAccount.id,
      userId: socialAccount.userId,
      platform: socialAccount.platform,
      externalId: socialAccount.externalId,
      handle: socialAccount.handle,
      status: socialAccount.status,
      accessTokenEnc: socialAccount.accessTokenEnc,
      refreshTokenEnc: socialAccount.refreshTokenEnc,
      tokenExpiresAt: socialAccount.tokenExpiresAt,
      scopes: socialAccount.scopes,
    })
    .from(socialAccount)
    .where(eq(socialAccount.id, accountId));
  return row;
}

// Every encryption uses a new IV, so the stored value identifies one exact version of the tokens.
function withTokens(accountId: string, accessTokenEnc: string) {
  return and(eq(socialAccount.id, accountId), eq(socialAccount.accessTokenEnc, accessTokenEnc));
}

/** Saves refreshed tokens unless the ones they come from (`previousEnc`) were replaced. */
export async function saveRefreshedTokens(
  accountId: string,
  tokens: EncryptedTokens,
  previousEnc: string,
): Promise<void> {
  const { refreshTokenEnc, ...rest } = tokens;
  await db
    .update(socialAccount)
    .set({ ...rest, ...(refreshTokenEnc ? { refreshTokenEnc } : {}), updatedAt: new Date() })
    .where(withTokens(accountId, previousEnc));
}

/**
 * Moves an account that still has `accessTokenEnc` to `needs_reauth`. Returns false when it
 * already was, so the caller notifies only once per transition.
 */
export async function setNeedsReauth(accountId: string, accessTokenEnc: string): Promise<boolean> {
  const updated = await db
    .update(socialAccount)
    .set({ status: 'needs_reauth', updatedAt: new Date() })
    .where(and(withTokens(accountId, accessTokenEnc), ne(socialAccount.status, 'needs_reauth')))
    .returning({ id: socialAccount.id });
  return updated.length > 0;
}
