import { randomUUID } from 'node:crypto';

import { eq } from 'drizzle-orm';

import { db } from '@/db/client';
import { user } from '@/db/schema';

export type OwnerUser = {
  id: string;
  email: string;
  name: string;
  timezone: string;
  theme: string;
};

const ownerColumns = {
  id: user.id,
  email: user.email,
  name: user.name,
  timezone: user.timezone,
  theme: user.theme,
};

async function findByEmail(email: string): Promise<OwnerUser | undefined> {
  const [row] = await db.select(ownerColumns).from(user).where(eq(user.email, email));
  return row;
}

/**
 * Returns the single owner of the app, creating the row on first access. This is the only
 * lookup by email: every other query uses the returned `id`.
 */
export async function ensureOwnerUser(email: string): Promise<OwnerUser> {
  const existing = await findByEmail(email);
  if (existing) return existing;

  await db
    .insert(user)
    .values({ id: randomUUID(), name: email.split('@')[0] || email, email, emailVerified: true })
    .onConflictDoNothing({ target: user.email });
  const created = await findByEmail(email);
  if (!created) {
    throw new Error('Owner user could not be created');
  }
  return created;
}
