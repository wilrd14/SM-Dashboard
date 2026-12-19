import { describe, expect, it } from 'vitest';

import { loadEnv } from '@/shared/config/env';

const validEnv = {
  DATABASE_URL: 'postgresql://sm_dashboard:sm_dashboard@localhost:5432/sm_dashboard',
  APP_URL: 'http://localhost:3000',
  BETTER_AUTH_SECRET: 'replace-with-at-least-32-random-characters',
  TOKEN_ENCRYPTION_KEY: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
  CRON_SECRET: 'replace-with-a-long-random-string',
};

describe('loadEnv', () => {
  it('throws a readable error when DATABASE_URL is missing', () => {
    const source = {
      APP_URL: validEnv.APP_URL,
      BETTER_AUTH_SECRET: validEnv.BETTER_AUTH_SECRET,
      TOKEN_ENCRYPTION_KEY: validEnv.TOKEN_ENCRYPTION_KEY,
      CRON_SECRET: validEnv.CRON_SECRET,
    };

    expect(() => loadEnv(source)).toThrow(/Invalid environment variables:[\s\S]*DATABASE_URL/);
  });

  it('accepts missing social network variables', () => {
    const env = loadEnv(validEnv);

    expect(env.DATABASE_URL).toBe(validEnv.DATABASE_URL);
    expect(env.META_APP_ID).toBeUndefined();
    expect(env.X_CLIENT_ID).toBeUndefined();
    expect(env.GOOGLE_CLIENT_SECRET).toBeUndefined();
  });
});
