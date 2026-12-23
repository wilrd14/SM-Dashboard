import { and, asc, eq, gt, gte, isNull, lt, min, ne, notExists, or, sql } from 'drizzle-orm';

import { db } from '@/db/client';
import { socialAccount, syncRun } from '@/db/schema';
import type { Platform } from '@/modules/providers/types';

// A run still open after 10 minutes was cut off (SYSTEM-ARCHITECTURE.md §15). Uses the database
// clock, which also sets `started_at`.
const STALE_BEFORE = sql`now() - interval '10 minutes'`;

export type SyncTrigger = 'cron' | 'manual' | 'connect';

/** What a sync needs to know about an account. Token columns are read by `accounts` only. */
export type SyncTarget = {
  id: string;
  userId: string;
  platform: Platform;
  externalId: string;
  handle: string;
  lastSyncedAt: Date | null;
};

/** `replacedFrom` is when the first run that failed after the last finished one had started. */
export type OpenRun = { runId: string; replacedFrom?: Date };

export async function findSyncTarget(accountId: string): Promise<SyncTarget | undefined> {
  const [row] = await db
    .select({
      id: socialAccount.id,
      userId: socialAccount.userId,
      platform: socialAccount.platform,
      externalId: socialAccount.externalId,
      handle: socialAccount.handle,
      lastSyncedAt: socialAccount.lastSyncedAt,
    })
    .from(socialAccount)
    .where(eq(socialAccount.id, accountId));
  return row;
}

/** A network whose accounts wait longer: none of their runs can have started since `before`. */
export type SlowerPlatform = { platform: Platform; before: Date };

// Counts every run, not only the ones that succeeded: a failed one may have used paid reads.
function noRunSince(before: Date) {
  return notExists(
    db
      .select({ id: syncRun.id })
      .from(syncRun)
      .where(and(eq(syncRun.socialAccountId, socialAccount.id), gte(syncRun.startedAt, before))),
  );
}

/** Active accounts never synced or synced before `before`, oldest first. */
export async function listAccountsDueForSync(
  before: Date,
  limit: number,
  slower: SlowerPlatform[],
): Promise<string[]> {
  const rows = await db
    .select({ id: socialAccount.id })
    .from(socialAccount)
    .where(
      and(
        eq(socialAccount.status, 'active'),
        or(isNull(socialAccount.lastSyncedAt), lt(socialAccount.lastSyncedAt, before)),
        ...slower.map((it) => or(ne(socialAccount.platform, it.platform), noRunSince(it.before))),
      ),
    )
    .orderBy(sql`${socialAccount.lastSyncedAt} asc nulls first`, asc(socialAccount.id))
    .limit(limit);
  return rows.map((row) => row.id);
}

/**
 * Atomically records a manual sync request when the last one is older than `notAfter`.
 * Two requests racing for the same account cannot both pass.
 */
export async function claimManualSync(
  userId: string,
  accountId: string,
  now: Date,
  notAfter: Date,
): Promise<'claimed' | 'rate_limited' | 'not_found'> {
  const owned = and(eq(socialAccount.id, accountId), eq(socialAccount.userId, userId));
  const claimed = await db
    .update(socialAccount)
    .set({ lastManualSyncAt: now })
    .where(
      and(
        owned,
        or(isNull(socialAccount.lastManualSyncAt), lt(socialAccount.lastManualSyncAt, notAfter)),
      ),
    )
    .returning({ id: socialAccount.id });
  if (claimed.length > 0) {
    return 'claimed';
  }
  const [exists] = await db.select({ id: socialAccount.id }).from(socialAccount).where(owned);
  return exists ? 'rate_limited' : 'not_found';
}

/** Gives back the turn claimed at `claimedAt` when no sync came out of it. */
export async function releaseManualSync(accountId: string, claimedAt: Date): Promise<void> {
  await db
    .update(socialAccount)
    .set({ lastManualSyncAt: null })
    .where(and(eq(socialAccount.id, accountId), eq(socialAccount.lastManualSyncAt, claimedAt)));
}

export type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

// Makes everything that opens a run or stores its data on an account go one after the other.
async function lockAccount(tx: Transaction, accountId: string): Promise<void> {
  await tx
    .select({ id: socialAccount.id })
    .from(socialAccount)
    .where(eq(socialAccount.id, accountId))
    .for('no key update');
}

/** False once the run was replaced, went stale or lost its account: it must not write anymore. */
export async function isRunOpen(
  runId: string,
  executor: Pick<Transaction, 'select'> = db,
): Promise<boolean> {
  const rows = await executor
    .select({ id: syncRun.id })
    .from(syncRun)
    .where(and(eq(syncRun.id, runId), eq(syncRun.status, 'running')));
  return rows.length > 0;
}

/** Locks the account and throws if the run is no longer open. First step of every data write. */
export async function lockForOpenRun(
  tx: Transaction,
  accountId: string,
  runId: string,
): Promise<void> {
  await lockAccount(tx, accountId);
  if (!(await isRunOpen(runId, tx))) {
    throw new Error('Sync run is closed');
  }
}

// An account has at most one open run, because opening another one closes it here.
async function replaceOpenRun(tx: Transaction, accountId: string): Promise<void> {
  const now = new Date();
  await tx
    .update(syncRun)
    .set({
      status: 'error',
      errorCode: 'CONFLICT',
      errorMessage: 'Replaced by a newer run',
      finishedAt: now,
      updatedAt: now,
    })
    .where(and(eq(syncRun.socialAccountId, accountId), eq(syncRun.status, 'running')));
}

// A failed run may have stored snapshots before it was cut, whoever closed it. The runs of an
// account never overlap, so nothing stored since then belongs to a successful one.
async function failedSince(tx: Transaction, accountId: string): Promise<Date | undefined> {
  const ofAccount = eq(syncRun.socialAccountId, accountId);
  const lastSuccess = tx
    .select({ at: sql`coalesce(max(${syncRun.startedAt}), '-infinity')` })
    .from(syncRun)
    .where(and(ofAccount, eq(syncRun.status, 'success')));
  const [failed] = await tx
    .select({ from: min(syncRun.startedAt) })
    .from(syncRun)
    .where(and(ofAccount, eq(syncRun.status, 'error'), gt(syncRun.startedAt, lastSuccess)));
  return failed?.from ?? undefined;
}

/**
 * Opens a run unless another one already covers the request: it is still in progress or it
 * succeeded after `requestedAt`. Then returns that run with `opened: false`, so overlapping
 * syncs never store the same snapshots twice (RNF-05). The new run replaces an
 * open one that went stale and, on `connect`, any open one: it works with the previous tokens.
 */
export async function startSyncRun(
  accountId: string,
  trigger: SyncTrigger,
  requestedAt: Date,
): Promise<OpenRun & { opened: boolean }> {
  return db.transaction(async (tx) => {
    await lockAccount(tx, accountId);
    const [covering] = await tx
      .select({ id: syncRun.id })
      .from(syncRun)
      .where(
        and(
          eq(syncRun.socialAccountId, accountId),
          or(
            trigger === 'connect'
              ? undefined
              : and(eq(syncRun.status, 'running'), gte(syncRun.startedAt, STALE_BEFORE)),
            and(eq(syncRun.status, 'success'), gt(syncRun.finishedAt, requestedAt)),
          ),
        ),
      )
      .limit(1);
    if (covering) {
      return { runId: covering.id, opened: false };
    }
    await replaceOpenRun(tx, accountId);
    const replacedFrom = await failedSince(tx, accountId);
    const [row] = await tx
      .insert(syncRun)
      .values({
        socialAccountId: accountId,
        trigger,
        status: 'running',
        // `now()` is from before the wait for the lock, so runs could be dated out of order.
        startedAt: sql`clock_timestamp()`,
      })
      .returning({ id: syncRun.id });
    if (!row) {
      throw new Error('Sync run insert returned no row');
    }
    return { runId: row.id, opened: true, replacedFrom };
  });
}

/** Closes an open run. One that was already closed, as when it went stale, does not change. */
export async function finishSyncRun(
  runId: string,
  outcome: { status: 'success' } | { status: 'error'; errorCode: string; errorMessage: string },
): Promise<void> {
  const now = new Date();
  await db
    .update(syncRun)
    .set({
      status: outcome.status,
      errorCode: outcome.status === 'error' ? outcome.errorCode : null,
      errorMessage: outcome.status === 'error' ? outcome.errorMessage : null,
      finishedAt: now,
      updatedAt: now,
    })
    .where(and(eq(syncRun.id, runId), eq(syncRun.status, 'running')));
}

/** Closes as `error` the runs of any account that were left open. Returns how many there were. */
export async function closeStaleSyncRuns(): Promise<number> {
  const now = new Date();
  const closed = await db
    .update(syncRun)
    .set({
      status: 'error',
      errorCode: 'INTERNAL',
      errorMessage: 'Run not closed after 10 minutes',
      finishedAt: now,
      updatedAt: now,
    })
    .where(and(eq(syncRun.status, 'running'), lt(syncRun.startedAt, STALE_BEFORE)))
    .returning({ id: syncRun.id });
  return closed.length;
}
