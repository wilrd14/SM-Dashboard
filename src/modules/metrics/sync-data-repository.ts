import { and, eq, gte, inArray, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

import { db } from '@/db/client';
import {
  accountMetricDaily,
  externalPost,
  postMetricSnapshot,
  socialAccount,
  syncRun,
  user,
} from '@/db/schema';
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
): Promise<Date[]> {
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
    return [];
  }
  let removed: { capturedAt: Date }[] = [];
  if (run.replacedFrom) {
    const replaced = snapshots.map((snapshot) => snapshot.externalPostId);
    removed = await tx
      .delete(postMetricSnapshot)
      .where(
        and(
          inArray(postMetricSnapshot.externalPostId, replaced),
          gte(postMetricSnapshot.createdAt, run.replacedFrom),
        ),
      )
      .returning({ capturedAt: postMetricSnapshot.capturedAt });
  }
  await tx.insert(postMetricSnapshot).values(snapshots);
  return removed.map((snapshot) => snapshot.capturedAt);
}

/**
 * Sets the impressions of every day since `from` to what the total of each post grew that day: its
 * highest total of the day minus the highest one of the earlier days. A post without an earlier one
 * counts whole if it was published after the last successful sync of an earlier day, else not at
 * all. Works from the snapshots alone, so repeating it replaces the days instead of adding to them.
 */
async function estimateImpressions(tx: Transaction, accountId: string, from: Date): Promise<void> {
  const timeZone = sql`(select ${user.timezone} from ${user}
    join ${socialAccount} on ${socialAccount.userId} = ${user.id}
    where ${socialAccount.id} = ${accountId})`;
  // Same day as the metrics the networks give: the user's, but never after the one in UTC.
  const dayOf = (at: SQL | AnyPgColumn) =>
    sql`least((${at} at time zone ${timeZone})::date, (${at} at time zone 'UTC')::date)`;
  const firstDay = dayOf(sql`${from.toISOString()}::timestamptz`);
  const total = sql`coalesce(${postMetricSnapshot.impressions}, ${postMetricSnapshot.views})`;

  await tx
    .update(accountMetricDaily)
    .set({ impressions: null })
    .where(
      and(
        eq(accountMetricDaily.socialAccountId, accountId),
        sql`${accountMetricDaily.date} >= ${firstDay}`,
      ),
    );
  await tx.execute(sql`
    with day_total as (
      select ${externalPost.id} as post_id,
        ${externalPost.publishedAt} as published_at,
        ${dayOf(postMetricSnapshot.capturedAt)} as day, max(${total}) as total
      from ${externalPost}
      join ${postMetricSnapshot} on ${postMetricSnapshot.externalPostId} = ${externalPost.id}
      where ${externalPost.socialAccountId} = ${accountId} and ${total} is not null
      group by ${externalPost.id}, day
    ), growth as (
      select *, max(total) over (
        partition by post_id order by day rows between unbounded preceding and 1 preceding
      ) as previous
      from day_total
    )
    insert into ${accountMetricDaily} (social_account_id, date, impressions)
    select ${accountId}::uuid, day, sum(greatest(total - coalesce(previous, 0), 0))
    from growth
    where day >= ${firstDay} and (previous is not null or published_at > (
      select max(${syncRun.startedAt}) from ${syncRun}
      where ${syncRun.socialAccountId} = ${accountId} and ${syncRun.status} = 'success'
        and ${dayOf(syncRun.startedAt)} < growth.day
    ))
    group by day
    on conflict (social_account_id, date)
    do update set impressions = excluded.impressions, updated_at = now()`);
}

/**
 * Upserts posts by `(account, external_id)` and adds one snapshot at `capturedAt` per
 * post with metrics (snapshots are a history, so each run adds one, in place of the ones
 * stored by the runs that failed since the last successful one). With `estimate`, for the networks
 * without daily impressions, it also works them out for today and the days whose snapshots it replaced.
 */
export async function upsertPostsWithSnapshots(
  accountId: string,
  run: OpenRun,
  posts: PostToStore[],
  capturedAt: Date,
  estimate: boolean,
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
    const removed = await storeSnapshots(tx, run, posts, ids, capturedAt);
    if (estimate) {
      const first = Math.min(...[capturedAt, ...removed].map((at) => at.getTime()));
      await estimateImpressions(tx, accountId, new Date(first));
    }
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
