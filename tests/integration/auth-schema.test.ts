import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

for (const file of ['.env', '.env.local']) {
  try {
    process.loadEnvFile(file);
  } catch {
    // Optional local env files.
  }
}

import { user } from '@/db/schema';
import { loadEnv } from '@/shared/config/env';

const env = loadEnv();
const databaseUrl = env.DATABASE_URL_TEST ?? env.DATABASE_URL;

describe('auth schema', () => {
  const client = postgres(databaseUrl, { max: 1 });
  const db = drizzle(client);

  beforeAll(async () => {
    await client`truncate table "user" cascade`;
  });

  afterAll(async () => {
    await client`truncate table "user" cascade`;
    await client.end();
  });

  it('inserts a user and reads timezone and theme defaults', async () => {
    await db.insert(user).values({
      id: 'user-defaults',
      name: 'Demo',
      email: 'demo@example.com',
    });

    const [row] = await db.select().from(user).where(eq(user.id, 'user-defaults'));

    expect(row?.timezone).toBe('UTC');
    expect(row?.theme).toBe('system');
  });

  it('rejects a theme outside light, dark and system', async () => {
    await expect(
      db.insert(user).values({
        id: 'user-bad-theme',
        name: 'Demo',
        email: 'bad-theme@example.com',
        theme: 'neon',
      }),
    ).rejects.toThrow();
  });
});
