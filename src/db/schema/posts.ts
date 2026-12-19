import { relations } from 'drizzle-orm';
import { bigint, index, pgEnum, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';

import { socialAccount } from './accounts';

export const mediaTypeEnum = pgEnum('media_type', ['text', 'image', 'video', 'carousel']);

export const externalPost = pgTable(
  'external_post',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    socialAccountId: uuid('social_account_id')
      .notNull()
      .references(() => socialAccount.id, { onDelete: 'cascade' }),
    externalId: text('external_id').notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull(),
    caption: text('caption'),
    permalink: text('permalink').notNull(),
    mediaType: mediaTypeEnum('media_type').notNull(),
    thumbnailUrl: text('thumbnail_url'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('external_post_account_external_unique').on(table.socialAccountId, table.externalId),
    index('external_post_account_published_at_idx').on(
      table.socialAccountId,
      table.publishedAt.desc(),
    ),
  ],
);

export const postMetricSnapshot = pgTable(
  'post_metric_snapshot',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    externalPostId: uuid('external_post_id')
      .notNull()
      .references(() => externalPost.id, { onDelete: 'cascade' }),
    capturedAt: timestamp('captured_at', { withTimezone: true }).notNull(),
    impressions: bigint('impressions', { mode: 'number' }),
    reach: bigint('reach', { mode: 'number' }),
    likes: bigint('likes', { mode: 'number' }),
    comments: bigint('comments', { mode: 'number' }),
    shares: bigint('shares', { mode: 'number' }),
    saves: bigint('saves', { mode: 'number' }),
    views: bigint('views', { mode: 'number' }),
    engagements: bigint('engagements', { mode: 'number' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('post_metric_snapshot_post_captured_at_idx').on(
      table.externalPostId,
      table.capturedAt.desc(),
    ),
  ],
);

export const externalPostRelations = relations(externalPost, ({ one, many }) => ({
  socialAccount: one(socialAccount, {
    fields: [externalPost.socialAccountId],
    references: [socialAccount.id],
  }),
  snapshots: many(postMetricSnapshot),
}));

export const postMetricSnapshotRelations = relations(postMetricSnapshot, ({ one }) => ({
  externalPost: one(externalPost, {
    fields: [postMetricSnapshot.externalPostId],
    references: [externalPost.id],
  }),
}));
