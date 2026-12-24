import { z } from 'zod';

const optionalUrl = z.url().optional().catch(undefined);
// TikTok can send null for a value it does not have: it is absent, never 0.
const optionalText = z
  .string()
  .nullish()
  .transform((value) => value ?? undefined);
const countSchema = z
  .number()
  .int()
  .nonnegative()
  .nullish()
  .transform((value) => value ?? undefined);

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
      display_name: optionalText,
      username: optionalText,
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
  id: z.string().nullish(),
  create_time: z.number().int().nullish(),
  cover_image_url: optionalUrl,
  share_url: optionalUrl,
  video_description: optionalText,
  title: optionalText,
  like_count: countSchema,
  comment_count: countSchema,
  share_count: countSchema,
  view_count: countSchema,
});
export type TikTokVideo = z.output<typeof videoSchema> & { id: string; create_time: number };

/** A video without id or date cannot be stored, so it is left out instead of losing the list. */
function hasIdAndDate(video: z.output<typeof videoSchema>): video is TikTokVideo {
  return Boolean(video.id) && typeof video.create_time === 'number';
}

export const videoListResponseSchema = z.object({
  data: z.object({
    videos: z
      .array(videoSchema)
      .nullish()
      .transform((videos) => (videos ?? []).filter(hasIdAndDate)),
    cursor: z
      .number()
      .int()
      .nullish()
      .transform((value) => value ?? undefined),
    has_more: z.boolean().nullish(),
  }),
});
