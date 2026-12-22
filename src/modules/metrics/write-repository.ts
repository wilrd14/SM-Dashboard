import { and, asc, eq, gt, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';

import { db } from '@/db/client';
import {
  accountMetricDaily,
  externalPost,
  postMetricSnapshot,
  socialAccount,
  syncRun,
} from '@/db/schema';
import type { DailyAccountMetrics, ExternalPostData, Platform } from '@/modules/providers/types';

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

/** `replacedFrom` is when the run this one replaced had started. */
export type OpenRun = { runId: string; replacedFrom?: Date };

export type PostToStore = ExternalPostData & { engagements: number | null };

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

/** Active accounts never synced or synced before `before`, oldest first. */
export async function listAccountsDueForSync(before: Date, limit: number): Promise<string[]> {
  const rows = await db
    .select({ id: socialAccount.id })
    .from(socialAccount)
    .where(
      and(
        eq(socialAccount.status, 'active'),
        or(isNull(socialAccount.lastSyncedAt), lt(socialAccount.lastSyncedAt, before)),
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

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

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

async function lockForOpenRun(tx: Transaction, accountId: string, runId: string): Promise<void> {
  await lockAccount(tx, accountId);
  if (!(await isRunOpen(runId, tx))) {
    throw new Error('Sync run is closed');
  }
}

async function replaceOpenRuns(tx: Transaction, accountId: string): Promise<Date | undefined> {
  const now = new Date();
  const replaced = await tx
    .update(syncRun)
    .set({
      status: 'error',
      errorCode: 'CONFLICT',
      errorMessage: 'Replaced by a new connection',
      finishedAt: now,
      updatedAt: now,
    })
    .where(and(eq(syncRun.socialAccountId, accountId), eq(syncRun.status, 'running')))
    .returning({ startedAt: syncRun.startedAt });
  return replaced.map((run) => run.startedAt).sort((a, b) => a.getTime() - b.getTime())[0];
}

/**
 * Opens a run unless another one already covers the request: it is still in progress or it
 * succeeded after `requestedAt`. Then returns that run with `opened: false`, so overlapping
 * syncs never store the same snapshots twice (RNF-05). A `connect` run replaces the open one
 * instead, because that one works with the previous tokens.
 */
export async function startSyncRun(
  accountId: string,
  trigger: SyncTrigger,
  requestedAt: Date,
): Promise<OpenRun & { opened: boolean }> {
  return db.transaction(async (tx) => {
    await lockAccount(tx, accountId);
    const replacedFrom = trigger === 'connect' ? await replaceOpenRuns(tx, accountId) : undefined;
    const [covering] = await tx
      .select({ id: syncRun.id })
      .from(syncRun)
      .where(
        and(
          eq(syncRun.socialAccountId, accountId),
          or(
            and(eq(syncRun.status, 'running'), gte(syncRun.startedAt, STALE_BEFORE)),
            and(eq(syncRun.status, 'success'), gt(syncRun.finishedAt, requestedAt)),
          ),
        ),
      )
      .limit(1);
    if (covering) {
      return { runId: covering.id, opened: false };
    }
    const [row] = await tx
      .insert(syncRun)
      .values({ socialAccountId: accountId, trigger, status: 'running' })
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

/** Upserts by `(account, date)`: running twice never duplicates a day. */
export async function upsertDailyMetrics(
  accountId: string,
  runId: string,
  rows: DailyAccountMetrics[],
): Promise<void> {
  if (rows.length === 0) {
    return;
  }
  await db.transaction(async (tx) => {
    await lockForOpenRun(tx, accountId, runId);
    await tx
      .insert(accountMetricDaily)
      .values(
        rows.map((row) => ({
          socialAccountId: accountId,
          date: row.date,
          followers: row.followers ?? null,
          impressions: row.impressions ?? null,
          reach: row.reach ?? null,
          engagements: row.engagements ?? null,
          profileViews: row.profileViews ?? null,
        })),
      )
      .onConflictDoUpdate({
        target: [accountMetricDaily.socialAccountId, accountMetricDaily.date],
        set: {
          followers: sql`excluded.followers`,
          impressions: sql`excluded.impressions`,
          reach: sql`excluded.reach`,
          engagements: sql`excluded.engagements`,
          profileViews: sql`excluded.profile_views`,
          updatedAt: new Date(),
        },
      });
  });
}

/**
 * Upserts posts by `(account, external_id)` and adds one metrics snapshot per post at
 * `capturedAt` (snapshots are a history, so each run adds one, in place of the one stored by
 * the run it replaced).
 */
export async function upsertPostsWithSnapshots(
  accountId: string,
  run: OpenRun,
  posts: PostToStore[],
  capturedAt: Date,
): Promise<void> {
  if (posts.length === 0) {
    return;
  }
  await db.transaction(async (tx) => {
    await lockForOpenRun(tx, accountId, run.runId);
    const stored = await tx
      .insert(externalPost)
      .values(
        posts.map((post) => ({
          socialAccountId: accountId,
          externalId: post.externalId,
          publishedAt: post.publishedAt,
          caption: post.caption ?? null,
          permalink: post.permalink,
          mediaType: post.mediaType,
          thumbnailUrl: post.thumbnailUrl ?? null,
        })),
      )
      .onConflictDoUpdate({
        target: [externalPost.socialAccountId, externalPost.externalId],
        set: {
          publishedAt: sql`excluded.published_at`,
          caption: sql`excluded.caption`,
          permalink: sql`excluded.permalink`,
          mediaType: sql`excluded.media_type`,
          thumbnailUrl: sql`excluded.thumbnail_url`,
          updatedAt: capturedAt,
        },
      })
      .returning({ id: externalPost.id, externalId: externalPost.externalId });
    const ids = new Map(stored.map((row) => [row.externalId, row.id]));
    if (run.replacedFrom) {
      await tx
        .delete(postMetricSnapshot)
        .where(
          and(
            inArray(postMetricSnapshot.externalPostId, [...ids.values()]),
            gte(postMetricSnapshot.createdAt, run.replacedFrom),
          ),
        );
    }
    await tx.insert(postMetricSnapshot).values(
      posts.flatMap((post) => {
        const externalPostId = ids.get(post.externalId);
        if (!externalPostId) {
          return [];
        }
        const { metrics } = post;
        return [
          {
            externalPostId,
            capturedAt,
            impressions: metrics.impressions ?? null,
            reach: metrics.reach ?? null,
            likes: metrics.likes ?? null,
            comments: metrics.comments ?? null,
            shares: metrics.shares ?? null,
            saves: metrics.saves ?? null,
            views: metrics.views ?? null,
            engagements: post.engagements,
          },
        ];
      }),
    );
  });
}

export async function markSynced(accountId: string, runId: string, at: Date): Promise<void> {
  await db.transaction(async (tx) => {
    await lockForOpenRun(tx, accountId, runId);
    await tx
      .update(socialAccount)
      .set({ lastSyncedAt: at, updatedAt: at })
      .where(eq(socialAccount.id, accountId));
  });
}
