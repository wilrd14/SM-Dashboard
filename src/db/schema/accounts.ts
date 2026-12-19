import { relations, sql } from 'drizzle-orm';
import {
  bigint,
  date,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { user } from './auth';

export const platformEnum = pgEnum('platform', [
  'instagram',
  'facebook',
  'x',
  'linkedin',
  'tiktok',
  'youtube',
  'mock',
]);

export const socialAccountStatusEnum = pgEnum('social_account_status', [
  'active',
  'needs_reauth',
  'error',
]);

export const socialAccount = pgTable(
  'social_account',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    platform: platformEnum('platform').notNull(),
    externalId: text('external_id').notNull(),
    handle: text('handle').notNull(),
    displayName: text('display_name').notNull(),
    avatarUrl: text('avatar_url'),
    profileUrl: text('profile_url').notNull(),
    accessTokenEnc: text('access_token_enc').notNull(),
    refreshTokenEnc: text('refresh_token_enc'),
    tokenExpiresAt: timestamp('token_expires_at', { withTimezone: true }),
    scopes: text('scopes')
      .array()
      .notNull()
      .default(sql` '{}'::text[] `),
    status: socialAccountStatusEnum('status').notNull().default('active'),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    lastManualSyncAt: timestamp('last_manual_sync_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('social_account_user_platform_external_unique').on(
      table.userId,
      table.platform,
      table.externalId,
    ),
    index('social_account_status_last_synced_at_idx').on(table.status, table.lastSyncedAt),
  ],
);

export const accountMetricDaily = pgTable(
  'account_metric_daily',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    socialAccountId: uuid('social_account_id')
      .notNull()
      .references(() => socialAccount.id, { onDelete: 'cascade' }),
    date: date('date').notNull(),
    followers: bigint('followers', { mode: 'number' }),
    impressions: bigint('impressions', { mode: 'number' }),
    reach: bigint('reach', { mode: 'number' }),
    engagements: bigint('engagements', { mode: 'number' }),
    profileViews: bigint('profile_views', { mode: 'number' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('account_metric_daily_account_date_unique').on(table.socialAccountId, table.date),
  ],
);

export const socialAccountRelations = relations(socialAccount, ({ one, many }) => ({
  user: one(user, { fields: [socialAccount.userId], references: [user.id] }),
  dailyMetrics: many(accountMetricDaily),
}));

export const accountMetricDailyRelations = relations(accountMetricDaily, ({ one }) => ({
  socialAccount: one(socialAccount, {
    fields: [accountMetricDaily.socialAccountId],
    references: [socialAccount.id],
  }),
}));
