import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { nextCookies } from 'better-auth/next-js';

import { db } from '@/db/client';
import * as schema from '@/db/schema';
import { getEnv } from '@/shared/config/env';
import { isValidTimeZone } from '@/shared/lib/dates';

const env = getEnv();

function normalizeTimezone(value: unknown): string {
  return typeof value === 'string' && isValidTimeZone(value) ? value : 'UTC';
}

export const auth = betterAuth({
  appName: 'SM-Dashboard',
  baseURL: env.APP_URL,
  secret: env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, {
    provider: 'pg',
    schema,
  }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
  },
  user: {
    additionalFields: {
      timezone: {
        type: 'string',
        defaultValue: 'UTC',
        required: false,
        input: true,
      },
      theme: {
        type: 'string',
        defaultValue: 'system',
        required: false,
        input: false,
      },
    },
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user) => ({
          data: {
            ...user,
            timezone: normalizeTimezone(user.timezone),
          },
        }),
      },
    },
  },
  advanced: {
    useSecureCookies: process.env.NODE_ENV === 'production',
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: 'lax',
    },
  },
  plugins: [nextCookies()],
});

export type AuthSession = typeof auth.$Infer.Session;
