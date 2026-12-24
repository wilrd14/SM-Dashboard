import { NextRequest } from 'next/server';
import postgres from 'postgres';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadEnv } from '@/shared/config/env';

for (const file of ['.env', '.env.local']) {
  try {
    process.loadEnvFile(file);
  } catch {
    // Optional local env files.
  }
}

const OWNER = 'accounts-connect@example.com';
const env = loadEnv();
const databaseUrl = env.DATABASE_URL_TEST ?? env.DATABASE_URL;
process.env.DATABASE_URL = databaseUrl;
// Fixed, because the tests compare whole URLs.
process.env.APP_URL = 'http://localhost:3000';
process.env.AUTH_MODE = 'local';
process.env.OWNER_EMAIL = OWNER;
process.env.ENABLE_MOCK_PROVIDER = 'true';
// No credentials for X, so it must show as "not configured".
delete process.env.X_CLIENT_ID;
delete process.env.X_CLIENT_SECRET;

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: async () => undefined,
}));

const startRoute = await import('@/app/api/connect/[platform]/route');
const callbackRoute = await import('@/app/api/connect/[platform]/callback/route');
const { mockProvider } = await import('@/modules/providers/mock');
const { decryptSecret } = await import('@/shared/lib/crypto');

const client = postgres(databaseUrl, { max: 1 });

function params(platform: string) {
  return { params: Promise.resolve({ platform }) };
}

async function start(platform: string, query = '') {
  return startRoute.GET(
    new NextRequest(`http://localhost:3000/api/connect/${platform}${query}`),
    params(platform),
  );
}

async function callback(platform: string, url: string, cookie?: string) {
  const headers = cookie ? { cookie: `oauth_state=${cookie}` } : undefined;
  return callbackRoute.GET(new NextRequest(url, { headers }), params(platform));
}

/** Runs the whole mock flow: start → mock network → callback. */
async function connectMock(query = '', tamper?: (url: URL) => void) {
  const started = await start('mock', query);
  const location = new URL(started.headers.get('location') ?? '');
  tamper?.(location);
  return callback('mock', location.toString(), started.cookies.get('oauth_state')?.value);
}

function page(name: string) {
  return {
    tokens: { accessToken: `mock-access-${name}`, scopes: [] },
    profile: {
      externalId: `mock-${name}`,
      handle: name,
      displayName: name,
      profileUrl: `https://example.com/mock/${name}`,
    },
  };
}

/** Each account with its decrypted token and the result of its syncs. */
async function connected() {
  const rows = await client`
    select sa.external_id, sa.access_token_enc,
      array(select r.status::text from sync_run r where r.social_account_id = sa.id) as runs
    from social_account sa join "user" u on u.id = sa.user_id
    where u.email = ${OWNER} order by sa.external_id`;
  return rows.map((row) => [row.external_id, decryptSecret(row.access_token_enc), row.runs]);
}

async function accountRows() {
  return client`
    select sa.id, sa.status, sa.access_token_enc, sa.refresh_token_enc, sa.external_id
    from social_account sa join "user" u on u.id = sa.user_id
    where u.email = ${OWNER}`;
}

beforeEach(async () => {
  await client`delete from "user" where email = ${OWNER}`;
});

afterAll(async () => {
  await client`delete from "user" where email = ${OWNER}`;
  await client.end();
});

describe('connect routes with the mock provider', () => {
  it('starts the flow with a signed httpOnly state cookie and a 302 to the network', async () => {
    const response = await start('mock');
    expect(response.status).toBe(302);
    const location = new URL(response.headers.get('location') ?? '');
    expect(location.pathname).toBe('/api/connect/mock/callback');
    expect(location.searchParams.get('state')).toBeTruthy();
    const setCookie = response.headers.get('set-cookie') ?? '';
    expect(setCookie).toMatch(/oauth_state=v1/);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/Max-Age=600/);
    expect(setCookie).toMatch(/SameSite=lax/i);
  });

  it('creates an active account with encrypted tokens and clears the cookie', async () => {
    const response = await connectMock();

    const rows = await accountRows();
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(
      `http://localhost:3000/accounts?connected=${row?.id}`,
    );
    expect(response.headers.get('set-cookie')).toMatch(/oauth_state=;.*Max-Age=0/i);
    expect(row?.status).toBe('active');
    expect(row?.access_token_enc).toMatch(/^v1:/);
    expect(decryptSecret(String(row?.access_token_enc))).toBe('mock-access-demo');
    expect(decryptSecret(String(row?.refresh_token_enc))).toBe('mock-refresh-demo');
  });

  it('does not duplicate the account when it is connected twice', async () => {
    const first = await connectMock();
    const second = await connectMock();
    expect(second.headers.get('location')).toBe(first.headers.get('location'));
    expect(await accountRows()).toHaveLength(1);
  });

  it.each([
    ['a different state', (url: URL) => url.searchParams.set('state', 'forged')],
    ['a missing state', (url: URL) => url.searchParams.delete('state')],
  ])('redirects to oauth_state on %s and creates nothing', async (_label, tamper) => {
    const response = await connectMock('', tamper);
    expect(response.headers.get('location')).toBe(
      'http://localhost:3000/accounts?error=oauth_state',
    );
    expect(await accountRows()).toHaveLength(0);
  });

  it('redirects to oauth_state when the cookie is missing', async () => {
    const started = await start('mock');
    const response = await callback('mock', started.headers.get('location') ?? '');
    expect(response.headers.get('location')).toContain('error=oauth_state');
    expect(await accountRows()).toHaveLength(0);
  });

  it.each(['x', 'not-a-network'])('redirects %s to not_configured', async (platform) => {
    const response = await start(platform);
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(
      'http://localhost:3000/accounts?error=not_configured',
    );
    expect(response.headers.get('set-cookie')).toBeNull();
    const back = await callback(platform, `http://localhost:3000/api/connect/${platform}/callback`);
    expect(back.headers.get('location')).toContain('error=not_configured');
  });

  it('reconnects on the same account and sets it back to active', async () => {
    await connectMock();
    const [row] = await accountRows();
    await client`update social_account set status = 'needs_reauth' where id = ${String(row?.id)}`;

    const response = await connectMock(`?accountId=${row?.id}`);

    expect(response.headers.get('location')).toBe(
      `http://localhost:3000/accounts?connected=${row?.id}`,
    );
    const rows = await accountRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe('active');
  });

  it('connects every authorized account with its own token and first sync', async () => {
    const exchange = vi.spyOn(mockProvider, 'exchangeCode');
    try {
      exchange.mockResolvedValueOnce([page('a-fail'), page('b')]);
      const response = await connectMock();
      expect(response.headers.get('location')).toContain('/accounts?connected=');
      expect(await connected()).toEqual([
        ['mock-a-fail', 'mock-access-a-fail', ['error']],
        ['mock-b', 'mock-access-b', ['success']],
      ]);
    } finally {
      exchange.mockRestore();
    }
  });

  it('reconnects only the requested account, which must be among the authorized ones', async () => {
    await connectMock();
    const [row] = await accountRows();
    const exchange = vi.spyOn(mockProvider, 'exchangeCode');
    try {
      const renewed = { ...page('demo'), tokens: { accessToken: 'renewed', scopes: [] } };
      exchange.mockResolvedValueOnce([page('other'), renewed]);
      const response = await connectMock(`?accountId=${row?.id}`);
      expect(response.headers.get('location')).toContain(`connected=${row?.id}`);
      const expected = [['mock-demo', 'renewed', ['success', 'success']]];
      expect(await connected()).toEqual(expected);

      exchange.mockResolvedValueOnce([page('other'), page('another')]);
      const mismatch = await connectMock(`?accountId=${row?.id}`);
      expect(mismatch.headers.get('location')).toContain('error=account_mismatch');
      expect(await connected()).toEqual(expected);
    } finally {
      exchange.mockRestore();
    }
  });

  it('refuses to reconnect an account that does not exist for the user', async () => {
    const missing = await start('mock', '?accountId=8a1f2f4e-1d3c-4b5a-9e6f-7a8b9c0d1e2f');
    expect(missing.headers.get('location')).toContain('error=not_found');
    const invalid = await start('mock', '?accountId=not-a-uuid');
    expect(invalid.headers.get('location')).toContain('error=not_found');
  });
});
