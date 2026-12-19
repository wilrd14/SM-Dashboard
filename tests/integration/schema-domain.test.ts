import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  accountMetricDaily,
  externalPost,
  postMetricSnapshot,
  socialAccount,
  syncRun,
  user,
} from '@/db/schema';
import { loadEnv } from '@/shared/config/env';

for (const file of ['.env', '.env.local']) {
  try {
    process.loadEnvFile(file);
  } catch {
    // Optional local env files.
  }
}

const env = loadEnv();
const databaseUrl = env.DATABASE_URL_TEST ?? env.DATABASE_URL;

describe('domain schema', () => {
  const client = postgres(databaseUrl, { max: 1 });
  const db = drizzle(client);

  beforeAll(async () => {
    await client`begin`;
    // auth-schema tests truncate "user"; hold the table until this file finishes.
    await client`lock table "user" in access exclusive mode`;
    await client`delete from "user" where id like 'schema-user-%'`;
  });

  afterAll(async () => {
    await client`delete from "user" where id like 'schema-user-%'`;
    await client`commit`;
    await client.end();
  });

  async function createAccount(suffix: string) {
    const userId = `schema-user-${suffix}`;
    await db.insert(user).values({
      id: userId,
      name: 'Schema',
      email: `${suffix}@example.com`,
    });
    const [accountRow] = await db
      .insert(socialAccount)
      .values({
        userId,
        platform: 'instagram',
        externalId: `ext-${suffix}`,
        handle: `handle_${suffix}`,
        displayName: 'Cuenta',
        profileUrl: 'https://example.com/cuenta',
        accessTokenEnc: 'v1:fake:fake:fake',
      })
      .returning({ id: socialAccount.id });
    if (!accountRow) {
      throw new Error('Social account was not inserted');
    }
    return { userId, accountId: accountRow.id };
  }

  it('deletes all domain rows when the user is deleted', async () => {
    const { userId, accountId } = await createAccount('cascade-user');
    await db.insert(accountMetricDaily).values({
      socialAccountId: accountId,
      date: '2026-01-01',
      followers: 10,
    });
    const [post] = await db
      .insert(externalPost)
      .values({
        socialAccountId: accountId,
        externalId: 'post-1',
        publishedAt: new Date('2026-01-02T00:00:00Z'),
        permalink: 'https://example.com/posts/1',
        mediaType: 'image',
      })
      .returning({ id: externalPost.id });
    if (!post) {
      throw new Error('Post was not inserted');
    }
    await db.insert(postMetricSnapshot).values({
      externalPostId: post.id,
      capturedAt: new Date('2026-01-03T00:00:00Z'),
      likes: 3,
      engagements: 3,
    });
    await db.insert(syncRun).values({
      socialAccountId: accountId,
      trigger: 'manual',
      status: 'success',
    });

    await db.delete(user).where(eq(user.id, userId));

    expect(await db.select().from(socialAccount)).toHaveLength(0);
    expect(await db.select().from(accountMetricDaily)).toHaveLength(0);
    expect(await db.select().from(externalPost)).toHaveLength(0);
    expect(await db.select().from(postMetricSnapshot)).toHaveLength(0);
    expect(await db.select().from(syncRun)).toHaveLength(0);
  });

  it('deletes account metrics, posts, snapshots and sync runs when the social account is deleted', async () => {
    const { accountId } = await createAccount('cascade-account');
    await db.insert(accountMetricDaily).values({
      socialAccountId: accountId,
      date: '2026-02-01',
      followers: 4,
    });
    const [post] = await db
      .insert(externalPost)
      .values({
        socialAccountId: accountId,
        externalId: 'post-2',
        publishedAt: new Date('2026-02-02T00:00:00Z'),
        permalink: 'https://example.com/posts/2',
        mediaType: 'video',
      })
      .returning({ id: externalPost.id });
    if (!post) {
      throw new Error('Post was not inserted');
    }
    await db.insert(postMetricSnapshot).values({
      externalPostId: post.id,
      capturedAt: new Date('2026-02-03T00:00:00Z'),
      views: 8,
      engagements: 1,
    });
    await db.insert(syncRun).values({
      socialAccountId: accountId,
      trigger: 'cron',
      status: 'error',
      errorCode: 'PROVIDER_TEMPORARY',
    });

    await db.delete(socialAccount).where(eq(socialAccount.id, accountId));

    expect(await db.select().from(accountMetricDaily)).toHaveLength(0);
    expect(await db.select().from(externalPost)).toHaveLength(0);
    expect(await db.select().from(postMetricSnapshot)).toHaveLength(0);
    expect(await db.select().from(syncRun)).toHaveLength(0);
  });

  it('rejects two daily metrics for the same account and date', async () => {
    const { accountId } = await createAccount('unique-day');
    await db.insert(accountMetricDaily).values({
      socialAccountId: accountId,
      date: '2026-03-01',
      followers: 1,
    });
    await client`savepoint duplicate_day`;
    await expect(
      db.insert(accountMetricDaily).values({
        socialAccountId: accountId,
        date: '2026-03-01',
        followers: 2,
      }),
    ).rejects.toThrow();
    await client`rollback to savepoint duplicate_day`;
  });
});
