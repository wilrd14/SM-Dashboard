import { z } from 'zod';

// https://docs.x.com/fundamentals/authentication/oauth-2-0/oauth-1-0a-token-exchange
export const tokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive(),
  refresh_token: z.string().min(1).optional(),
  scope: z.string().optional(),
});

// Only for display: one that is not a URL counts as absent.
const optionalUrl = z.url().optional().catch(undefined);
// A value that is missing or not as expected is absent, never 0.
const optionalCount = z.number().int().nonnegative().optional().catch(undefined);

// https://docs.x.com/x-api/users/get-my-user
export const meSchema = z.object({
  data: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    username: z.string().min(1),
    profile_image_url: optionalUrl,
    public_metrics: z.object({ followers_count: optionalCount }).optional().catch(undefined),
  }),
});

const optionalNote = z.object({ text: z.string() }).optional().catch(undefined);

const postSchema = z.object({
  id: z.string().min(1),
  text: z.string().optional().catch(undefined),
  // The OpenAPI file (https://api.x.com/2/openapi.json) names it `note_post` and the guides
  // `note_tweet`: https://docs.x.com/x-api/fundamentals/data-dictionary
  note_post: optionalNote,
  note_tweet: optionalNote,
  created_at: z.string().pipe(z.coerce.date()),
  attachments: z
    .object({ media_keys: z.array(z.string()).nullish() })
    .optional()
    .catch(undefined),
  public_metrics: z
    .object({
      impression_count: optionalCount,
      like_count: optionalCount,
      reply_count: optionalCount,
      // The OpenAPI file names it `repost_count` and the guides `retweet_count`.
      repost_count: optionalCount,
      retweet_count: optionalCount,
      quote_count: optionalCount,
      bookmark_count: optionalCount,
    })
    .optional()
    .catch(undefined),
});
export type XPost = z.output<typeof postSchema>;

const mediaSchema = z.object({
  media_key: z.string(),
  type: z.string(),
  url: optionalUrl,
  preview_image_url: optionalUrl,
});
export type XMedia = z.output<typeof mediaSchema>;

// https://docs.x.com/x-api/users/get-posts
export const postsSchema = z
  .object({
    // An item that is not as expected becomes null, so that the others are kept and still counted.
    data: z.array(postSchema.nullable().catch(null)).optional(),
    includes: z
      .object({ media: z.array(mediaSchema.nullable().catch(null)).optional() })
      .optional(),
    meta: z.object({ next_token: z.string().min(1).optional() }).optional(),
  })
  // Without posts X still sends `meta`: an answer with neither is an error, not an empty list.
  .refine(({ data, meta }) => data !== undefined || meta !== undefined);
