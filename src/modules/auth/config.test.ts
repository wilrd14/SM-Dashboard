import { describe, expect, it } from 'vitest';

import { loadEnv } from '@/shared/config/env';

import { LOCAL_OWNER_EMAIL, resolveAuthConfig } from './config';

const base = {
  DATABASE_URL: 'postgresql://localhost/test',
  APP_URL: 'http://localhost:3000',
  TOKEN_ENCRYPTION_KEY: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
  CRON_SECRET: 'cron',
};

describe('resolveAuthConfig', () => {
  it('uses Cloudflare Access by default and requires its variables', () => {
    expect(() => resolveAuthConfig(loadEnv(base), 'production')).toThrow(
      'Cloudflare Access is missing: CF_ACCESS_TEAM_DOMAIN, CF_ACCESS_AUD, OWNER_EMAIL',
    );
  });

  it('reads the Access settings and lower-cases the owner email', () => {
    const env = loadEnv({
      ...base,
      CF_ACCESS_TEAM_DOMAIN: 'https://team.cloudflareaccess.com',
      CF_ACCESS_AUD: 'aud',
      OWNER_EMAIL: 'Williams@Example.com',
    });
    expect(resolveAuthConfig(env, 'production')).toEqual({
      mode: 'cloudflare-access',
      ownerEmail: 'williams@example.com',
      teamDomain: 'https://team.cloudflareaccess.com',
      audience: 'aud',
    });
  });

  it('allows local mode outside production, with the seed demo user by default', () => {
    const env = loadEnv({ ...base, AUTH_MODE: 'local' });
    expect(resolveAuthConfig(env, 'development')).toEqual({
      mode: 'local',
      ownerEmail: LOCAL_OWNER_EMAIL,
    });
  });

  it('refuses local mode in production', () => {
    const env = loadEnv({ ...base, AUTH_MODE: 'local' });
    expect(() => resolveAuthConfig(env, 'production')).toThrow(
      'AUTH_MODE=local is not allowed in production',
    );
  });

  it('rejects an unknown mode', () => {
    expect(() => loadEnv({ ...base, AUTH_MODE: 'off' })).toThrow('AUTH_MODE');
  });
});
