import { z } from 'zod';

/** The Data API sends counts as text and omits the hidden ones. */
const countSchema = z.string().regex(/^\d+$/).transform(Number).optional();

// A new channel can have empty thumbnails, which must not block the connection.
const thumbnailsSchema = z.record(z.string(), z.object({ url: z.url() })).catch({});

// https://developers.google.com/youtube/v3/docs/channels
export const channelSnippetsSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().min(1),
        snippet: z.object({
          title: z.string(),
          customUrl: z.string().optional(),
          thumbnails: thumbnailsSchema,
        }),
      }),
    )
    .default([]),
});

export const channelStatusSchema = z.object({
  items: z
    .array(
      z.object({
        snippet: z.object({ publishedAt: z.coerce.date().optional() }).optional(),
        statistics: z.object({ subscriberCount: countSchema }).optional(),
      }),
    )
    .default([]),
});

export const channelUploadsSchema = z.object({
  items: z
    .array(
      z.object({
        contentDetails: z
          .object({ relatedPlaylists: z.object({ uploads: z.string().optional() }).optional() })
          .optional(),
      }),
    )
    .default([]),
});

// https://developers.google.com/youtube/v3/docs/playlistItems
export const uploadsPageSchema = z.object({
  nextPageToken: z.string().optional(),
  items: z
    .array(
      z.object({
        contentDetails: z.object({
          videoId: z.string().min(1),
          // Omitted for deleted videos.
          videoPublishedAt: z.coerce.date().optional(),
        }),
      }),
    )
    .default([]),
});

// https://developers.google.com/youtube/v3/docs/videos
const videoSchema = z.object({
  id: z.string().min(1),
  snippet: z.object({
    title: z.string(),
    publishedAt: z.coerce.date(),
    liveBroadcastContent: z.string().optional(),
    thumbnails: thumbnailsSchema,
  }),
  status: z.object({ privacyStatus: z.string() }),
  statistics: z
    .object({ viewCount: countSchema, likeCount: countSchema, commentCount: countSchema })
    .default({}),
});
export type Video = z.output<typeof videoSchema>;
export const videosSchema = z.object({ items: z.array(videoSchema).default([]) });

/**
 * Analytics table as one object per row, read by header because the column order is not fixed:
 * https://developers.google.com/youtube/analytics/data_model#best-practices
 */
export const dailyReportSchema = z
  .object({
    columnHeaders: z.array(z.object({ name: z.string() })).default([]),
    // Omitted when there is no data for the range.
    rows: z.array(z.array(z.unknown())).default([]),
  })
  .transform(({ columnHeaders, rows }) =>
    rows.map((row) => Object.fromEntries(columnHeaders.map(({ name }, i) => [name, row[i]]))),
  )
  .pipe(
    z.array(
      z.object({
        day: z.iso.date(),
        views: z.number().int(),
        likes: z.number().int(),
        comments: z.number().int(),
        shares: z.number().int(),
      }),
    ),
  );
