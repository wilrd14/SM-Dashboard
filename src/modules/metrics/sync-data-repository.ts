import { and, eq, gte, inArray, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

import { db } from '@/db/client';
import { accountMetricDaily, externalPost, postMetricSnapshot, socialAccount } from '@/db/schema';
import type { DailyAccountMetrics, ExternalPostData } from '@/modules/providers/types';

import { lockForOpenRun, type OpenRun, type Transaction } from './write-repository';

export type PostToStore = ExternalPostData & { engagements: number | null };

// A network can stop sending a value it gave before: the stored one stays.
function keepIfMissing(column: AnyPgColumn): SQL {
  return sql`coalesce(excluded.${sql.identifier(column.name)}, ${column})`;
}

/** Upserts by `(account, date)`: running twice never duplicates a day nor loses a value. */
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
          followers: keepIfMissing(accountMetricDaily.followers),
          impressions: keepIfMissing(accountMetricDaily.impressions),
          reach: keepIfMissing(accountMetricDaily.reach),
          engagements: keepIfMissing(accountMetricDaily.engagements),
          profileViews: keepIfMissing(accountMetricDaily.profileViews),
          updatedAt: new Date(),
        },
      });
  });
}

async function storeSnapshots(
  tx: Transaction,
  run: OpenRun,
  posts: PostToStore[],
  ids: Map<string, string>,
  capturedAt: Date,
): Promise<void> {
  const snapshots = posts.flatMap((post) => {
    const externalPostId = ids.get(post.externalId);
    const { metrics } = post;
    // An empty snapshot would hide the values of the previous one.
    if (!externalPostId || Object.values(metrics).every((value) => value === undefined)) {
      return [];
    }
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
  });
  if (snapshots.length === 0) {
    return;
  }
  if (run.replacedFrom) {
    const replaced = snapshots.map((snapshot) => snapshot.externalPostId);
    await tx
      .delete(postMetricSnapshot)
      .where(
        and(
          inArray(postMetricSnapshot.externalPostId, replaced),
          gte(postMetricSnapshot.createdAt, run.replacedFrom),
        ),
      );
  }
  await tx.insert(postMetricSnapshot).values(snapshots);
}

/**
 * Upserts posts by `(account, external_id)` and adds one snapshot at `capturedAt` per
 * post with metrics (snapshots are a history, so each run adds one, in place of the ones
 * stored by the runs that failed since the last successful one).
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
    await storeSnapshots(tx, run, posts, ids, capturedAt);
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
