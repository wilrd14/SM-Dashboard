import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { notification, socialAccount, user } from '@/db/schema';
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
const userId = 'settings-owner';
const { deleteAccount, updatePreferences } = await import('@/modules/settings/service');
const email = 'settings-owner@example.com';

describe('settings', () => {
  beforeAll(async () => {
    await client`delete from "user" where id = ${userId}`;
    await db.insert(user).values({ id: userId, name: 'Settings', email });
  });

  beforeEach(async () => {
    await guardClient`begin`;
    await guardClient`lock table "user" in access share mode`;
    const existing = await db.select().from(user).where(eq(user.id, userId));
    if (existing.length === 0) {
      await db.insert(user).values({ id: userId, name: 'Settings', email });
    }
  });

  afterEach(async () => {
    await guardClient`commit`;
  });

  afterAll(async () => {
    await client`delete from "user" where id = ${userId}`;
    await client.end();
    await guardClient.end();
  });

  it('rejects an invalid timezone and an unknown theme', async () => {
    const badZone = await updatePreferences(userId, { timezone: 'Not/AZone' });
    expect(badZone.ok).toBe(false);
    if (!badZone.ok) {
      expect(badZone.error.code).toBe('VALIDATION');
    }

    const badTheme = await updatePreferences(userId, { theme: 'sepia' });
    expect(badTheme.ok).toBe(false);
    if (!badTheme.ok) {
      expect(badTheme.error.code).toBe('VALIDATION');
    }
  });

  it('updates timezone and theme', async () => {
    const result = await updatePreferences(userId, {
      timezone: 'America/Santo_Domingo',
      theme: 'dark',
    });
    expect(result).toEqual({
      ok: true,
      data: { timezone: 'America/Santo_Domingo', theme: 'dark' },
    });
  });

  it('refuses deletion when the confirmation email differs and deletes cascaded data when it matches', async () => {
    await db.insert(socialAccount).values({
      userId,
      platform: 'instagram',
      externalId: 'settings-ext',
      handle: 'settings',
      displayName: 'Settings',
      profileUrl: 'https://example.com/settings',
      accessTokenEnc: 'v1:fake:fake:fake',
    });
    await db.insert(notification).values({
      userId,
      type: 'sync_failed',
      message: 'fallo',
      link: '/accounts',
    });

    const refused = await deleteAccount(userId, 'other@example.com');
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.error.code).toBe('VALIDATION');
    }
    expect(await db.select().from(user).where(eq(user.id, userId))).toHaveLength(1);

    const deleted = await deleteAccount(userId, email);
    expect(deleted).toEqual({ ok: true, data: { deleted: true } });
    expect(await db.select().from(user).where(eq(user.id, userId))).toHaveLength(0);
    expect(await db.select().from(socialAccount).where(eq(socialAccount.userId, userId))).toHaveLength(0);
    expect(await db.select().from(notification).where(eq(notification.userId, userId))).toHaveLength(0);
  });
});
