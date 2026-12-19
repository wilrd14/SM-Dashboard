import { createCipheriv, randomBytes } from 'node:crypto';
import { register } from 'node:module';

register(
  `data:text/javascript,${encodeURIComponent(`
    export async function resolve(specifier, context, nextResolve) {
      try {
        return await nextResolve(specifier, context);
      } catch (error) {
        if (specifier.startsWith('.') && !specifier.endsWith('.ts')) {
          return nextResolve(specifier + '.ts', context);
        }
        throw error;
      }
    }
  `)}`,
  import.meta.url,
);

import { hashPassword } from 'better-auth/crypto';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

for (const file of ['.env', '.env.local']) {
  try {
    process.loadEnvFile(file);
  } catch {
    // Optional local env files.
  }
}

const DEMO_EMAIL = 'demo@sm-dashboard.local';
const DEMO_USER_ID = 'demo-user';

const platforms = [
  'instagram',
  'facebook',
  'x',
  'linkedin',
  'tiktok',
  'youtube',
  'instagram',
  'facebook',
  'x',
  'linkedin',
] as const;

const mediaTypes = ['text', 'image', 'video', 'carousel'] as const;

function demoPassword(): string {
  return process.env.SEED_DEMO_PASSWORD || 'demo-password-example';
}

/** Same AES-256-GCM format as src/shared/lib/crypto.ts, without the @/ alias that Node cannot resolve here. */
function encryptSecret(plain: string): string {
  const key = Buffer.from(process.env.TOKEN_ENCRYPTION_KEY ?? '', 'base64');
  if (key.length !== 32) {
    throw new Error('TOKEN_ENCRYPTION_KEY must be 32 bytes encoded as base64');
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

function isoDate(daysAgo: number): string {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() - daysAgo);
  return date.toISOString().slice(0, 10);
}

function seeded(seed: number): number {
  const value = Math.sin(seed) * 10000;
  return value - Math.floor(value);
}

const {
  account,
  accountMetricDaily,
  externalPost,
  notification,
  postMetricSnapshot,
  socialAccount,
  syncRun,
  user,
} = await import('./schema/index' + '.ts');

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL is required to seed the demo data');
}
const client = postgres(databaseUrl, { max: 1 });
const db = drizzle(client);

async function seed(): Promise<void> {
  await db.delete(user).where(eq(user.email, DEMO_EMAIL));

  await db.insert(user).values({
    id: DEMO_USER_ID,
    name: 'Usuario demo',
    email: DEMO_EMAIL,
    emailVerified: true,
    timezone: 'America/Santo_Domingo',
    theme: 'system',
  });

  await db.insert(account).values({
    id: 'demo-credential',
    accountId: DEMO_USER_ID,
    providerId: 'credential',
    userId: DEMO_USER_ID,
    password: await hashPassword(demoPassword()),
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const accounts = platforms.map((platform, index) => ({
    userId: DEMO_USER_ID,
    platform,
    externalId: `demo-${platform}-${index + 1}`,
    handle: `demo_${platform}_${index + 1}`,
    displayName: `Cuenta demo ${index + 1}`,
    profileUrl: `https://example.com/${platform}/demo-${index + 1}`,
    accessTokenEnc: encryptSecret(`fake-access-token-${index + 1}`),
    refreshTokenEnc: encryptSecret(`fake-refresh-token-${index + 1}`),
    scopes: ['profile.read', 'metrics.read'],
    status: index === 9 ? ('needs_reauth' as const) : ('active' as const),
    lastSyncedAt: new Date(),
  }));

  const insertedAccounts = await db.insert(socialAccount).values(accounts).returning({
    id: socialAccount.id,
  });

  const dailyRows = insertedAccounts.flatMap((row, accountIndex) =>
    Array.from({ length: 365 }, (_, day) => {
      const base = Math.floor(seeded(accountIndex * 1000 + day) * 500);
      return {
        socialAccountId: row.id,
        date: isoDate(364 - day),
        followers: 1000 + accountIndex * 50 + day,
        impressions: 2000 + base,
        reach: 1200 + base,
        engagements: 80 + (base % 40),
        profileViews: 20 + (base % 15),
      };
    }),
  );
  await db.insert(accountMetricDaily).values(dailyRows);

  const postRows = Array.from({ length: 200 }, (_, index) => {
    const owner = insertedAccounts[index % insertedAccounts.length];
    if (!owner) {
      throw new Error('Missing demo account for post');
    }
    const publishedAt = new Date();
    publishedAt.setUTCDate(publishedAt.getUTCDate() - (index % 90));
    publishedAt.setUTCHours(12, 0, 0, 0);
    return {
      socialAccountId: owner.id,
      externalId: `demo-post-${index + 1}`,
      publishedAt,
      caption: `Publicación de demostración ${index + 1}`,
      permalink: `https://example.com/posts/demo-${index + 1}`,
      mediaType: mediaTypes[index % mediaTypes.length] ?? 'text',
    };
  });

  const insertedPosts = await db.insert(externalPost).values(postRows).returning({
    id: externalPost.id,
  });

  await db.insert(postMetricSnapshot).values(
    insertedPosts.map((post, index) => {
      const likes = 10 + (index % 30);
      const comments = index % 8;
      const shares = index % 5;
      const saves = index % 4;
      return {
        externalPostId: post.id,
        capturedAt: new Date(),
        impressions: 100 + index,
        reach: 70 + index,
        likes,
        comments,
        shares,
        saves,
        views: 40 + index,
        engagements: likes + comments + shares + saves,
      };
    }),
  );

  const failedAccount = insertedAccounts[0];
  if (!failedAccount) {
    throw new Error('Missing demo account for failed sync');
  }
  await db.insert(syncRun).values({
    socialAccountId: failedAccount.id,
    trigger: 'cron',
    startedAt: new Date(Date.now() - 60_000),
    finishedAt: new Date(),
    status: 'error',
    errorCode: 'PROVIDER_TEMPORARY',
    errorMessage: 'Fallo de demostración en la sincronización',
  });

  await db.insert(notification).values({
    userId: DEMO_USER_ID,
    type: 'sync_failed',
    message: 'No se pudo sincronizar una cuenta de demostración.',
    link: '/accounts',
  });
}

await seed();

await client.end();
