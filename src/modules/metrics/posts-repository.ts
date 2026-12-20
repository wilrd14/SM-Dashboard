import { and, count, desc, eq, gte, lt, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';

import { db } from '@/db/client';
import { externalPost, postMetricSnapshot, socialAccount } from '@/db/schema';
import { platformFilter, userDayStart } from '@/modules/metrics/repository';
import type { IsoDate, Platform } from '@/modules/metrics/repository';

// Post queries live apart from repository.ts to keep both files under the 300-line limit.
type SocialAccountRow = typeof socialAccount.$inferSelect;
type ExternalPostRow = typeof externalPost.$inferSelect;

/** `engagementRate`: engagements ÷ reach (÷ impressions without reach), 0–1; the UI shows it as %. */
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

/** Posts of one account published in the range (user's time zone), best rate first. */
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
      gte(externalPost.publishedAt, userDayStart(userId, from)),
      lt(externalPost.publishedAt, userDayStart(userId, to, 1)),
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
