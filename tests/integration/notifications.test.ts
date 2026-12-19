import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { notification, user } from '@/db/schema';
import { loadEnv } from '@/shared/config/env';

for (const file of ['.env', '.env.local']) {
  try {
    process.loadEnvFile(file);
  } catch {
    // optional
  }
}

const env = loadEnv();
const databaseUrl = env.DATABASE_URL_TEST ?? env.DATABASE_URL;
process.env.DATABASE_URL = databaseUrl;

const client = postgres(databaseUrl, { max: 1 });
const guardClient = postgres(databaseUrl, { max: 1 });
const db = drizzle(client);

const { countUnread, listRecent, markAllRead, notify } = await import('@/modules/notifications/service');

const ownerId = 'notify-owner';
const otherId = 'notify-other';

async function resetUsers() {
  await client`delete from "user" where id in (${ownerId}, ${otherId})`;
  await db.insert(user).values([
    { id: ownerId, name: 'Owner', email: 'notify-owner@example.com' },
    { id: otherId, name: 'Other', email: 'notify-other@example.com' },
  ]);
}

describe('notifications', () => {
  beforeAll(async () => {
    await resetUsers();
  });

  afterAll(async () => {
    await client`delete from "user" where id in (${ownerId}, ${otherId})`;
    await client.end();
    await guardClient.end();
  });

  it('creates, lists newest first with a limit, counts unread and marks only the owner read', async () => {
    // ACCESS SHARE blocks TRUNCATE from auth-schema tests without blocking normal writes.
    await guardClient.begin(async (guard) => {
    await guard`lock table "user" in access share mode`;
    await resetUsers();
    await db.delete(notification).where(eq(notification.userId, ownerId));
    await db.delete(notification).where(eq(notification.userId, otherId));

    for (let index = 1; index <= 3; index += 1) {
      await notify(ownerId, 'sync_failed', `Aviso ${index}`, '/accounts');
      await client`update notification set created_at = now() + (${index} || ' seconds')::interval where message = ${`Aviso ${index}`}`;
    }
    await notify(otherId, 'account_needs_reauth', 'Ajeno', '/accounts');

    const recent = await listRecent(ownerId, 2);
    expect(recent.map((row) => row.message)).toEqual(['Aviso 3', 'Aviso 2']);
    expect(recent.every((row) => row.userId === ownerId)).toBe(true);

    expect(await countUnread(ownerId)).toBe(3);
    expect(await countUnread(otherId)).toBe(1);

    expect(await markAllRead(ownerId)).toBe(3);
    expect(await countUnread(ownerId)).toBe(0);
    expect(await countUnread(otherId)).toBe(1);
    });
  });
});
