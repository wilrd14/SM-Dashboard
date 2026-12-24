import { z } from 'zod';

import { pagingSchema } from './api';

const count = z.number().int().optional();

export const tokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive().optional(),
  // Only apps enabled for programmatic refresh tokens receive one.
  refresh_token: z.string().min(1).optional(),
  scope: z.string().optional(),
});

// https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-access-control-by-role
const aclSchema = z.object({
  role: z.string().optional(),
  state: z.string().optional(),
  organization: z.string().optional(),
  organizationTarget: z.string().optional(),
});
export const aclPageSchema = z.object({
  elements: z.array(aclSchema).default([]),
  paging: pagingSchema,
});

// https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-lookup-api
export const organizationSchema = z.object({
  id: z.union([z.number().int(), z.string().regex(/^\d+$/)]),
  localizedName: z.string().optional(),
  vanityName: z.string().optional(),
});

export const networkSizeSchema = z.object({ firstDegreeSize: count });

const timeRangeSchema = z.object({ start: z.number() }).optional();

const shareStatistics = z
  .object({
    clickCount: count,
    commentCount: count,
    impressionCount: count,
    likeCount: count,
    shareCount: count,
    uniqueImpressionsCount: count,
    // The time-bound sample spells it in plural.
    uniqueImpressionsCounts: count,
  })
  .default({});

// https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/share-statistics
export const shareStatisticsSchema = z.object({
  elements: z
    .array(
      z.object({
        share: z.string().optional(),
        ugcPost: z.string().optional(),
        timeRange: timeRangeSchema,
        totalShareStatistics: shareStatistics,
      }),
    )
    .default([]),
});

// https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/page-statistics
export const pageStatisticsSchema = z.object({
  elements: z
    .array(
      z.object({
        timeRange: timeRangeSchema,
        totalPageStatistics: z
          .object({
            views: z.object({ allPageViews: z.object({ pageViews: count }).optional() }).optional(),
          })
          .optional(),
      }),
    )
    .default([]),
});

// https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/post-api-schema
const postSchema = z.object({
  id: z.string().min(1),
  commentary: z.string().optional(),
  lifecycleState: z.string().optional(),
  publishedAt: z.number().optional(),
  createdAt: z.number().optional(),
  distribution: z.object({ feedDistribution: z.string().optional() }).optional(),
  content: z
    .object({
      media: z.object({ id: z.string().optional() }).optional(),
      multiImage: z.unknown().optional(),
      carousel: z.unknown().optional(),
      article: z.unknown().optional(),
    })
    .optional(),
});
export type Post = z.output<typeof postSchema>;

// https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api
export const postsPageSchema = z.object({
  elements: z.array(postSchema).default([]),
  paging: pagingSchema,
});
