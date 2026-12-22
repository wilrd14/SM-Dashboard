import { z } from 'zod';

const optionalUrl = z.url().optional().catch(undefined);
const countSchema = z.number().int().nonnegative().optional();

// https://developers.tiktok.com/doc/oauth-user-access-token-management/
export const tokenSchema = z.object({
  open_id: z.string().min(1),
  scope: z.string().optional(),
  access_token: z.string().min(1),
  expires_in: z.number().positive(),
  refresh_token: z.string().min(1).optional(),
  refresh_expires_in: z.number().positive().optional(),
  token_type: z.string().optional(),
});

export const oauthErrorSchema = z.object({
  error: z.string().min(1),
});

// Display API wraps both data and errors in `{ data, error: { code, message, log_id } }`.
// https://developers.tiktok.com/doc/tiktok-api-v2-error-handling/
export const displayEnvelopeSchema = z.object({
  error: z.object({ code: z.string() }),
  data: z.unknown().optional(),
});

// https://developers.tiktok.com/doc/display-api-get-user-info/
export const userInfoResponseSchema = z.object({
  data: z.object({
    user: z.object({
      open_id: z.string().min(1),
      display_name: z.string().optional(),
      username: z.string().optional(),
      avatar_url: optionalUrl,
      profile_web_link: optionalUrl,
      profile_deep_link: optionalUrl,
    }),
  }),
});

export const userStatsResponseSchema = z.object({
  data: z.object({
    user: z.object({
      follower_count: countSchema,
    }),
  }),
});

// https://developers.tiktok.com/doc/display-api-list-videos/
const videoSchema = z.object({
  id: z.string().min(1),
  create_time: z.number().int(),
  cover_image_url: optionalUrl,
  share_url: optionalUrl,
  video_description: z.string().optional(),
  title: z.string().optional(),
  like_count: countSchema,
  comment_count: countSchema,
  share_count: countSchema,
  view_count: countSchema,
});
export type TikTokVideo = z.output<typeof videoSchema>;

export const videoListResponseSchema = z.object({
  data: z.object({
    videos: z.array(videoSchema).default([]),
    cursor: z.number().int().optional(),
    has_more: z.boolean().default(false),
  }),
});
