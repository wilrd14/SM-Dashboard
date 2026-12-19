import { relations } from 'drizzle-orm';
import { index, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { socialAccount } from './accounts';

export const syncTriggerEnum = pgEnum('sync_trigger', ['cron', 'manual', 'connect']);
export const syncRunStatusEnum = pgEnum('sync_run_status', ['running', 'success', 'error']);

export const syncRun = pgTable(
  'sync_run',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    socialAccountId: uuid('social_account_id')
      .notNull()
      .references(() => socialAccount.id, { onDelete: 'cascade' }),
    trigger: syncTriggerEnum('trigger').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    status: syncRunStatusEnum('status').notNull().default('running'),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('sync_run_account_started_at_idx').on(table.socialAccountId, table.startedAt.desc()),
  ],
);

export const syncRunRelations = relations(syncRun, ({ one }) => ({
  socialAccount: one(socialAccount, {
    fields: [syncRun.socialAccountId],
    references: [socialAccount.id],
  }),
}));
