import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { loadEnv } from '@/shared/config/env';

import {
  createTestSigner,
  signAccessToken,
  TEST_AUDIENCE,
  TEST_TEAM_DOMAIN,
} from '../../src/modules/auth/__fixtures__/access-token';

for (const file of ['.env', '.env.local']) {
  try {
    process.loadEnvFile(file);
  } catch {
    // Optional local env files.
  }
}

let currentHeaders = new Headers();
const notFoundMock = vi.fn(() => {
  throw new Error('NOT_FOUND');
});

vi.mock('next/headers', () => ({ headers: async () => currentHeaders }));
vi.mock('next/navigation', () => ({ notFound: () => notFoundMock() }));

const env = loadEnv();
const databaseUrl = env.DATABASE_URL_TEST ?? env.DATABASE_URL;
process.env.DATABASE_URL = databaseUrl;

const OWNER = 'auth-owner@example.com';
const signer = createTestSigner();
const accessConfig = {
  mode: 'cloudflare-access' as const,
  ownerEmail: OWNER,
  teamDomain: TEST_TEAM_DOMAIN,
  audience: TEST_AUDIENCE,
};

describe('owner session', () => {
  const client = postgres(databaseUrl, { max: 1 });

  beforeAll(async () => {
    await client`delete from "user" where email like 'auth-owner%'`;
  });

  afterAll(async () => {
    await client`delete from "user" where email like 'auth-owner%'`;
    await client.end();
  });

  it('creates the owner once and returns the same row afterwards', async () => {
    const { ensureOwnerUser } = await import('@/modules/auth/repository');

    const first = await ensureOwnerUser(OWNER);
    const second = await ensureOwnerUser(OWNER);

    expect(second).toEqual(first);
    expect(first).toMatchObject({
      email: OWNER,
      name: 'auth-owner',
      timezone: 'UTC',
      theme: 'system',
    });
    const rows = await client`select count(*)::int as n from "user" where email = ${OWNER}`;
    expect(rows[0]?.n).toBe(1);
  });

  it('resolves the owner from a valid Access token and nothing else', async () => {
    const { resolveSession } = await import('@/modules/auth/session');
    const token = signAccessToken(signer.privateKey, { email: OWNER });

    const session = await resolveSession(
      new Headers({ 'cf-access-jwt-assertion': token }),
      accessConfig,
      signer.fetchCerts,
    );
    expect(session?.user.email).toBe(OWNER);

    const guest = signAccessToken(signer.privateKey, { email: 'auth-owner-guest@example.com' });
    expect(
      await resolveSession(
        new Headers({ 'cf-access-jwt-assertion': guest }),
        accessConfig,
        signer.fetchCerts,
      ),
    ).toBeNull();
    expect(await resolveSession(new Headers(), accessConfig, signer.fetchCerts)).toBeNull();
  });

  it('uses the configured owner in local mode', async () => {
    const { resolveSession } = await import('@/modules/auth/session');
    const session = await resolveSession(new Headers(), {
      mode: 'local',
      ownerEmail: 'auth-owner-local@example.com',
    });
    expect(session?.user.email).toBe('auth-owner-local@example.com');
  });

  it('requireUser returns UNAUTHORIZED for actions and 404 for pages without Access', async () => {
    vi.stubEnv('AUTH_MODE', 'cloudflare-access');
    vi.stubEnv('CF_ACCESS_TEAM_DOMAIN', TEST_TEAM_DOMAIN);
    vi.stubEnv('CF_ACCESS_AUD', TEST_AUDIENCE);
    vi.stubEnv('OWNER_EMAIL', OWNER);
    vi.resetModules();
    const { requireUser } = await import('@/modules/auth/session');
    currentHeaders = new Headers();

    expect(await requireUser({ mode: 'action' })).toEqual({
      ok: false,
      error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
    });
    await expect(requireUser()).rejects.toThrow('NOT_FOUND');
    vi.unstubAllEnvs();
  });
});
