import { and, desc, eq, isNull, sql } from 'drizzle-orm';

import { db } from '@/db/client';
import { notification } from '@/db/schema';

export type NotificationType = 'account_needs_reauth' | 'sync_failed';

export type NotificationRow = typeof notification.$inferSelect;

export async function insertNotification(input: {
  userId: string;
  type: NotificationType;
  message: string;
  link: string;
}): Promise<NotificationRow> {
  const [row] = await db
    .insert(notification)
    .values({
      userId: input.userId,
      type: input.type,
      message: input.message,
      link: input.link,
    })
    .returning();
  if (!row) {
    throw new Error('Notification insert returned no row');
  }
  return row;
}

export async function listRecentNotifications(userId: string, limit: number): Promise<NotificationRow[]> {
  return db
    .select()
    .from(notification)
    .where(eq(notification.userId, userId))
    .orderBy(desc(notification.createdAt), desc(notification.id))
    .limit(limit);
}

export async function countUnreadNotifications(userId: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(notification)
    .where(and(eq(notification.userId, userId), isNull(notification.readAt)));
  return row?.count ?? 0;
}

export async function markNotificationsRead(userId: string): Promise<number> {
  const updated = await db
    .update(notification)
    .set({ readAt: new Date() })
    .where(and(eq(notification.userId, userId), isNull(notification.readAt)))
    .returning({ id: notification.id });
  return updated.length;
}
