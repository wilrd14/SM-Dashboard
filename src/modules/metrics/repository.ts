import { and, asc, count, desc, eq, gte, inArray, isNotNull, lt, lte, sql } from 'drizzle-orm';
import type { AnyColumn, SQL } from 'drizzle-orm';

import { db } from '@/db/client';
import { accountMetricDaily, externalPost, postMetricSnapshot, socialAccount } from '@/db/schema';

type SocialAccountRow = typeof socialAccount.$inferSelect;
type ExternalPostRow = typeof externalPost.$inferSelect;

export type Platform = SocialAccountRow['platform'];

/** Calendar day in UTC, `YYYY-MM-DD`. Ranges are inclusive on both ends. */
export type IsoDate = string;

/** `null` means no account in the filter reported that metric (shown as "No disponible"). */
export type MetricValues = {
  followers: number | null;
  impressions: number | null;
  reach: number | null;
  engagements: number | null;
  profileViews: number | null;
};

export type DailyMetrics = MetricValues & { date: IsoDate };

/** Range sums per account; `followers` is the latest reported value inside the range. */
export type AccountSummary = MetricValues & { accountId: string } & Pick<
    SocialAccountRow,
    'platform' | 'handle' | 'displayName' | 'avatarUrl' | 'profileUrl' | 'status' | 'lastSyncedAt'
  >;

/** `engagementRate` is engagements ÷ reach (÷ impressions without reach) as a 0–1 ratio. */
export type PostWithMetrics = { postId: string; accountId: string } & Pick<
  SocialAccountRow,
  'platform' | 'handle'
> &
  Pick<ExternalPostRow, 'publishedAt' | 'caption' | 'permalink' | 'mediaType' | 'thumbnailUrl'> & {
    impressions: number | null;
    reach: number | null;
    engagements: number | null;
    engagementRate: number | null;
    capturedAt: Date | null;
  };

export type PostFilters = { platforms?: Platform[]; accountId?: string };
export type PostSort = { by: 'date' | 'rate'; direction: 'asc' | 'desc' };
export type PostPage = {
  items: PostWithMetrics[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
};

export const POSTS_PAGE_SIZE = 25;

// SUM over only NULLs is NULL in PostgreSQL, which keeps "not reported" distinct from 0.
function sumOf(column: AnyColumn): SQL<number | null> {
  return sql<number | null>`sum(${column})`.mapWith(Number);
}

// Empty or missing list means "all platforms".
function platformFilter(platforms: Platform[] | undefined): SQL | undefined {
  return platforms && platforms.length > 0 ? inArray(socialAccount.platform, platforms) : undefined;
}

function dateRange(from: IsoDate, to: IsoDate): SQL | undefined {
  return and(gte(accountMetricDaily.date, from), lte(accountMetricDaily.date, to));
}

/** Daily totals across the user's accounts in the filter, one row per day that has data. */
export async function getDailyTotals(
  userId: string,
  from: IsoDate,
  to: IsoDate,
  platforms?: Platform[],
): Promise<DailyMetrics[]> {
  return db
    .select({
      date: accountMetricDaily.date,
      followers: sumOf(accountMetricDaily.followers),
      impressions: sumOf(accountMetricDaily.impressions),
      reach: sumOf(accountMetricDaily.reach),
      engagements: sumOf(accountMetricDaily.engagements),
      profileViews: sumOf(accountMetricDaily.profileViews),
    })
    .from(accountMetricDaily)
    .innerJoin(socialAccount, eq(socialAccount.id, accountMetricDaily.socialAccountId))
    .where(and(eq(socialAccount.userId, userId), dateRange(from, to), platformFilter(platforms)))
    .groupBy(accountMetricDaily.date)
    .orderBy(asc(accountMetricDaily.date));
}

/** Sum of each account's latest reported followers on or before `date`; null if none reported. */
export async function getLatestFollowers(
  userId: string,
  date: IsoDate,
  platforms?: Platform[],
): Promise<number | null> {
  const latest = db
    .selectDistinctOn([accountMetricDaily.socialAccountId], {
      followers: accountMetricDaily.followers,
    })
    .from(accountMetricDaily)
    .innerJoin(socialAccount, eq(socialAccount.id, accountMetricDaily.socialAccountId))
    .where(
      and(
        eq(socialAccount.userId, userId),
        lte(accountMetricDaily.date, date),
        isNotNull(accountMetricDaily.followers),
        platformFilter(platforms),
      ),
    )
    .orderBy(accountMetricDaily.socialAccountId, desc(accountMetricDaily.date))
    .as('latest_followers');

  const [row] = await db.select({ total: sumOf(latest.followers) }).from(latest);
  return row?.total ?? null;
}

/** Daily rows of one account; empty when the account does not belong to the user. */
export async function getAccountSeries(
  userId: string,
  accountId: string,
  from: IsoDate,
  to: IsoDate,
): Promise<DailyMetrics[]> {
  return db
    .select({
      date: accountMetricDaily.date,
      followers: accountMetricDaily.followers,
      impressions: accountMetricDaily.impressions,
      reach: accountMetricDaily.reach,
      engagements: accountMetricDaily.engagements,
      profileViews: accountMetricDaily.profileViews,
    })
    .from(accountMetricDaily)
    .innerJoin(socialAccount, eq(socialAccount.id, accountMetricDaily.socialAccountId))
    .where(
      and(eq(socialAccount.userId, userId), eq(socialAccount.id, accountId), dateRange(from, to)),
    )
    .orderBy(asc(accountMetricDaily.date));
}

/** One row per account in the filter (accounts without data included), never with token fields. */
export async function getAccountsSummary(
  userId: string,
  from: IsoDate,
  to: IsoDate,
  platforms?: Platform[],
): Promise<AccountSummary[]> {
  return db
    .select({
      accountId: socialAccount.id,
      platform: socialAccount.platform,
      handle: socialAccount.handle,
      displayName: socialAccount.displayName,
      avatarUrl: socialAccount.avatarUrl,
      profileUrl: socialAccount.profileUrl,
      status: socialAccount.status,
      lastSyncedAt: socialAccount.lastSyncedAt,
      followers: sql<
        number | null
      >`(array_agg(${accountMetricDaily.followers} order by ${accountMetricDaily.date} desc) filter (where ${accountMetricDaily.followers} is not null))[1]`.mapWith(
        Number,
      ),
      impressions: sumOf(accountMetricDaily.impressions),
      reach: sumOf(accountMetricDaily.reach),
      engagements: sumOf(accountMetricDaily.engagements),
      profileViews: sumOf(accountMetricDaily.profileViews),
    })
    .from(socialAccount)
    .leftJoin(
      accountMetricDaily,
      and(eq(accountMetricDaily.socialAccountId, socialAccount.id), dateRange(from, to)),
    )
    .where(and(eq(socialAccount.userId, userId), platformFilter(platforms)))
    .groupBy(socialAccount.id)
    .orderBy(asc(socialAccount.platform), asc(socialAccount.handle));
}

const latestSnapshot = db
  .select({
    impressions: postMetricSnapshot.impressions,
    reach: postMetricSnapshot.reach,
    engagements: postMetricSnapshot.engagements,
    capturedAt: postMetricSnapshot.capturedAt,
  })
  .from(postMetricSnapshot)
  .where(eq(postMetricSnapshot.externalPostId, externalPost.id))
  .orderBy(desc(postMetricSnapshot.capturedAt))
  .limit(1)
  .as('latest_snapshot');

// Rate definition from PRD §15: missing reach falls back to impressions; a 0 denominator gives null.
const engagementRate = sql<
  number | null
>`${latestSnapshot.engagements}::float8 / nullif(coalesce(${latestSnapshot.reach}, ${latestSnapshot.impressions}), 0)`.mapWith(
  Number,
);

// shortcut: lateral runs per matching post before LIMIT (~115 ms at 3,850 posts); page ids first.
function selectPosts(where: SQL | undefined) {
  return db
    .select({
      postId: externalPost.id,
      accountId: socialAccount.id,
      platform: socialAccount.platform,
      handle: socialAccount.handle,
      publishedAt: externalPost.publishedAt,
      caption: externalPost.caption,
      permalink: externalPost.permalink,
      mediaType: externalPost.mediaType,
      thumbnailUrl: externalPost.thumbnailUrl,
      impressions: latestSnapshot.impressions,
      reach: latestSnapshot.reach,
      engagements: latestSnapshot.engagements,
      engagementRate,
      capturedAt: latestSnapshot.capturedAt,
    })
    .from(externalPost)
    .innerJoin(socialAccount, eq(socialAccount.id, externalPost.socialAccountId))
    .leftJoinLateral(latestSnapshot, sql`true`)
    .where(where);
}

function nextUtcDay(day: IsoDate): Date {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date;
}

/** Posts of one account published in the range, best engagement rate (latest snapshot) first. */
export async function getTopPosts(
  userId: string,
  accountId: string,
  from: IsoDate,
  to: IsoDate,
  limit: number,
): Promise<PostWithMetrics[]> {
  return selectPosts(
    and(
      eq(socialAccount.userId, userId),
      eq(socialAccount.id, accountId),
      gte(externalPost.publishedAt, new Date(`${from}T00:00:00.000Z`)),
      lt(externalPost.publishedAt, nextUtcDay(to)),
    ),
  )
    .orderBy(
      sql`${engagementRate} desc nulls last`,
      desc(externalPost.publishedAt),
      desc(externalPost.id),
    )
    .limit(limit);
}

function postOrder(sort: PostSort): SQL[] {
  const direction = sort.direction === 'asc' ? sql`asc` : sql`desc`;
  const primary =
    sort.by === 'rate'
      ? sql`${engagementRate} ${direction} nulls last`
      : sql`${externalPost.publishedAt} ${direction}`;
  return [primary, desc(externalPost.publishedAt), desc(externalPost.id)];
}

/** Paginated list (25 per page, `page` starts at 1) of the user's synced posts with metrics. */
export async function listPublishedPosts(
  userId: string,
  filters: PostFilters,
  sort: PostSort,
  page: number,
): Promise<PostPage> {
  const where = and(
    eq(socialAccount.userId, userId),
    platformFilter(filters.platforms),
    filters.accountId ? eq(socialAccount.id, filters.accountId) : undefined,
  );
  const currentPage = Number.isInteger(page) && page > 0 ? page : 1;

  const [items, totals] = await Promise.all([
    selectPosts(where)
      .orderBy(...postOrder(sort))
      .limit(POSTS_PAGE_SIZE)
      .offset((currentPage - 1) * POSTS_PAGE_SIZE),
    db
      .select({ total: count() })
      .from(externalPost)
      .innerJoin(socialAccount, eq(socialAccount.id, externalPost.socialAccountId))
      .where(where),
  ]);

  const total = totals[0]?.total ?? 0;
  return {
    items,
    total,
    page: currentPage,
    pageSize: POSTS_PAGE_SIZE,
    pageCount: Math.ceil(total / POSTS_PAGE_SIZE),
  };
}
