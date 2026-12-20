import type { NotificationRow, NotificationType } from './repository';
import {
  countUnreadNotifications,
  insertNotification,
  listRecentNotifications,
  markNotificationsRead,
} from './repository';

export async function notify(
  userId: string,
  type: NotificationType,
  message: string,
  link: string,
): Promise<NotificationRow> {
  return insertNotification({ userId, type, message, link });
}

export async function listRecent(userId: string, limit = 20): Promise<NotificationRow[]> {
  return listRecentNotifications(userId, limit);
}

export async function countUnread(userId: string): Promise<number> {
  return countUnreadNotifications(userId);
}

/** Marks only the caller's unread notifications as read. */
export async function markAllRead(userId: string): Promise<number> {
  return markNotificationsRead(userId);
}
