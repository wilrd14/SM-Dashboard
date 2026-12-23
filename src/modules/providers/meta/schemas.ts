import { z } from 'zod';

// Only for display: one that is not a URL counts as absent.
const optionalUrl = z.url().optional().catch(undefined);

// Coercing alone would read null as 1970.
const requiredDate = z.string().pipe(z.coerce.date());

/** An item of a list that is not as expected becomes null, so that the others are kept. */
function orNull<Schema extends z.ZodType>(schema: Schema) {
  return schema.nullable().catch(null);
}

export const tokenSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().optional(),
  expires_in: z.number().positive().optional(),
});

// https://developers.facebook.com/docs/graph-api/results/
export const pagingSchema = z.object({
  next: z.url().optional(),
});

export const accountsSchema = z.object({
  data: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().optional(),
        access_token: z.string().min(1).optional(),
        link: optionalUrl,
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
  profile_picture_url: optionalUrl,
  followers_count: z.number().nonnegative().optional(),
});

export const metricsSchema = z.object({
  data: z
    .array(
      z.object({
        name: z.string(),
        period: z.string().optional(),
        values: z
          .array(orNull(z.object({ value: z.number(), end_time: z.coerce.date().optional() })))
          .default([]),
        // Instead of `values` with `metric_type=total_value`.
        total_value: z.object({ value: z.number() }).optional().catch(undefined),
      }),
    )
    .default([]),
});

export const instagramMediaSchema = z.object({
  id: z.string().min(1),
  caption: z.string().optional(),
  timestamp: requiredDate,
  media_type: z.string(),
  media_url: optionalUrl,
  thumbnail_url: optionalUrl,
  permalink: z.url(),
  like_count: z.number().nonnegative().optional(),
  comments_count: z.number().nonnegative().optional(),
});

export const instagramMediaListSchema = z.object({
  data: z.array(orNull(instagramMediaSchema)).default([]),
  paging: pagingSchema.optional(),
});

export const pagePostSchema = z.object({
  id: z.string().min(1),
  message: z.string().optional(),
  created_time: requiredDate,
  permalink_url: z.url(),
  full_picture: optionalUrl,
  attachments: z
    .object({ data: z.array(z.object({ media_type: z.string().optional() })).default([]) })
    .optional(),
  shares: z.object({ count: z.number().nonnegative() }).optional(),
  reactions: z.object({ summary: z.object({ total_count: z.number().nonnegative() }) }).optional(),
  comments: z.object({ summary: z.object({ total_count: z.number().nonnegative() }) }).optional(),
});

export const pagePostsSchema = z.object({
  data: z.array(orNull(pagePostSchema)).default([]),
  paging: pagingSchema.optional(),
});
