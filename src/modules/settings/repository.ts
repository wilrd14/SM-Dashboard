import { eq } from 'drizzle-orm';

import { db } from '@/db/client';
import { user } from '@/db/schema';

export type ThemePreference = 'light' | 'dark' | 'system';

export async function getUserPreferences(userId: string) {
  const [row] = await db
    .select({
      id: user.id,
      email: user.email,
      timezone: user.timezone,
      theme: user.theme,
    })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);
  return row;
}

export async function updateUserPreferences(
  userId: string,
  values: { timezone?: string; theme?: ThemePreference },
) {
  const [row] = await db
    .update(user)
    .set({
      ...(values.timezone !== undefined ? { timezone: values.timezone } : {}),
      ...(values.theme !== undefined ? { theme: values.theme } : {}),
    })
    .where(eq(user.id, userId))
    .returning({
      id: user.id,
      timezone: user.timezone,
      theme: user.theme,
    });
  return row;
}

/** Deletes the user. Foreign keys cascade to sessions, accounts and domain rows. */
export async function deleteUserById(userId: string): Promise<boolean> {
  const deleted = await db.delete(user).where(eq(user.id, userId)).returning({ id: user.id });
  return deleted.length > 0;
}
