import { and, asc, desc, eq, gte, inArray, isNotNull, lte, sql } from 'drizzle-orm';
import type { AnyColumn, SQL } from 'drizzle-orm';

import { db } from '@/db/client';
import { accountMetricDaily, socialAccount, user } from '@/db/schema';

type SocialAccountRow = typeof socialAccount.$inferSelect;

export type Platform = SocialAccountRow['platform'];

/** Calendar day, `YYYY-MM-DD`. Ranges are inclusive on both ends. */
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
export type DailyPlatformMetrics = DailyMetrics & { platform: Platform };

/** Range sums per account; `followers` is the latest reported value inside the range. */
export type AccountSummary = MetricValues & { accountId: string } & Pick<
    SocialAccountRow,
    'platform' | 'handle' | 'displayName' | 'avatarUrl' | 'profileUrl' | 'status' | 'lastSyncedAt'
  >;

// SUM over only NULLs is NULL in PostgreSQL, which keeps "not reported" distinct from 0.
function sumOf(column: AnyColumn): SQL<number | null> {
  return sql<number | null>`sum(${column})`.mapWith(Number);
}

// Empty or missing list means "all platforms".
export function platformFilter(platforms: Platform[] | undefined): SQL | undefined {
  return platforms && platforms.length > 0 ? inArray(socialAccount.platform, platforms) : undefined;
}

const rangeSums = {
  impressions: sumOf(accountMetricDaily.impressions),
  reach: sumOf(accountMetricDaily.reach),
  engagements: sumOf(accountMetricDaily.engagements),
  profileViews: sumOf(accountMetricDaily.profileViews),
};

function dateRange(from: IsoDate, to: IsoDate): SQL | undefined {
  return and(gte(accountMetricDaily.date, from), lte(accountMetricDaily.date, to));
}

// SQL start of `day` (+ `plusDays`) in the user's stored time zone, as a timestamptz.
export function userDayStart(userId: string, day: IsoDate, plusDays = 0): SQL {
  const timeZone = sql`(select ${user.timezone} from ${user} where ${user.id} = ${userId})`;
  return sql`((${day}::date + ${plusDays}::int)::timestamp at time zone ${timeZone})`;
}

/** The last `days` calendar days, ending today in the user's time zone. */
export async function getLastDaysRange(
  userId: string,
  days: number,
  now: Date = new Date(),
): Promise<{ from: IsoDate; to: IsoDate }> {
  const today = sql`(${now.toISOString()}::timestamptz at time zone ${user.timezone})::date`;
  const [row] = await db
    .select({
      from: sql<IsoDate>`(${today} - ${days - 1}::int)::text`,
      to: sql<IsoDate>`${today}::text`,
    })
    .from(user)
    .where(eq(user.id, userId));
  if (!row) throw new Error('User not found for date range');
  return row;
}

/** Totals per day and platform across the user's accounts in the filter (days with data only). */
export async function getDailyTotals(
  userId: string,
  from: IsoDate,
  to: IsoDate,
  platforms?: Platform[],
): Promise<DailyPlatformMetrics[]> {
  return db
    .select({
      date: accountMetricDaily.date,
      platform: socialAccount.platform,
      followers: sumOf(accountMetricDaily.followers),
      ...rangeSums,
    })
    .from(accountMetricDaily)
    .innerJoin(socialAccount, eq(socialAccount.id, accountMetricDaily.socialAccountId))
    .where(and(eq(socialAccount.userId, userId), dateRange(from, to), platformFilter(platforms)))
    .groupBy(accountMetricDaily.date, socialAccount.platform)
    .orderBy(asc(accountMetricDaily.date), asc(socialAccount.platform));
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
      ...rangeSums,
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
