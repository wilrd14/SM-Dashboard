import { z } from 'zod';

export const tokenSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().optional(),
  expires_in: z.number().positive().optional(),
});

// https://developers.facebook.com/docs/graph-api/results/
export const pagingSchema = z.object({
  cursors: z.object({ after: z.string().optional() }).optional(),
  next: z.string().optional(),
});

export const accountsSchema = z.object({
  data: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().optional(),
        access_token: z.string().min(1).optional(),
        link: z.url().optional(),
        instagram_business_account: z.object({ id: z.string().min(1) }).optional(),
      }),
    )
    .default([]),
  paging: pagingSchema.optional(),
});

// https://developers.facebook.com/docs/graph-api/reference/user/permissions/
export const permissionsSchema = z.object({
  data: z.array(z.object({ permission: z.string(), status: z.string() })),
  paging: pagingSchema.optional(),
});

export const instagramProfileSchema = z.object({
  id: z.string().min(1),
  username: z.string().optional(),
  name: z.string().optional(),
  profile_picture_url: z.url().optional(),
  followers_count: z.number().nonnegative().optional(),
});

export const metricsSchema = z.object({
  data: z
    .array(
      z.object({
        name: z.string(),
        period: z.string().optional(),
        values: z
          .array(
            z.object({
              value: z.union([z.number(), z.record(z.string(), z.number())]),
              end_time: z.coerce.date().optional(),
            }),
          )
          .default([]),
      }),
    )
    .default([]),
});

export const instagramMediaSchema = z.object({
  id: z.string().min(1),
  caption: z.string().optional(),
  timestamp: z.coerce.date(),
  media_type: z.string(),
  media_url: z.url().optional(),
  thumbnail_url: z.url().optional(),
  permalink: z.url(),
  like_count: z.number().nonnegative().optional(),
  comments_count: z.number().nonnegative().optional(),
});

export const instagramMediaListSchema = z.object({
  data: z.array(instagramMediaSchema).default([]),
  paging: pagingSchema.optional(),
});

export const pagePostSchema = z.object({
  id: z.string().min(1),
  message: z.string().optional(),
  created_time: z.coerce.date(),
  permalink_url: z.url(),
  full_picture: z.url().optional(),
  attachments: z
    .object({ data: z.array(z.object({ media_type: z.string().optional() })).default([]) })
    .optional(),
  shares: z.object({ count: z.number().nonnegative() }).optional(),
  reactions: z.object({ summary: z.object({ total_count: z.number().nonnegative() }) }).optional(),
  comments: z.object({ summary: z.object({ total_count: z.number().nonnegative() }) }).optional(),
});

export const pagePostsSchema = z.object({
  data: z.array(pagePostSchema).default([]),
  paging: pagingSchema.optional(),
});
