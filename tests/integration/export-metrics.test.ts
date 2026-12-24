import { NextRequest } from 'next/server';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { loadEnv } from '@/shared/config/env';

for (const file of ['.env', '.env.local']) {
  try {
    process.loadEnvFile(file);
  } catch {
    // Optional local env files.
  }
}

const OWNER = 'export-owner@example.com';
const OTHER = 'export-other@example.com';
const env = loadEnv();
const databaseUrl = env.DATABASE_URL_TEST ?? env.DATABASE_URL;
process.env.DATABASE_URL = databaseUrl;
process.env.AUTH_MODE = 'local';
process.env.OWNER_EMAIL = OWNER;

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));

const { GET } = await import('@/app/api/export/metrics/route');
const client = postgres(databaseUrl, { max: 1 });

function request(query: string): NextRequest {
  return new NextRequest(`http://localhost:3000/api/export/metrics${query}`);
}

async function csvLines(query: string): Promise<string[]> {
  const response = await GET(request(query));
  expect(response.status).toBe(200);
  return (await response.text()).trimEnd().split('\r\n');
}

async function createAccount(userId: string, platform: string, name: string): Promise<string> {
  const [row] = await client<{ id: string }[]>`
    insert into social_account
      (user_id, platform, external_id, handle, display_name, profile_url, access_token_enc)
    values (${userId}, ${platform}, ${name}, ${name}, ${name}, 'https://example.com', 'v1:f:f:f')
    returning id`;
  if (!row) throw new Error('Account not inserted');
  return row.id;
}

beforeAll(async () => {
  await client`delete from "user" where email in (${OWNER}, ${OTHER})`;
  await client`insert into "user" (id, name, email) values
    ('export-owner', 'Owner', ${OWNER}), ('export-other', 'Other', ${OTHER})`;
  const insta = await createAccount('export-owner', 'instagram', 'Café "Sol", S.A.');
  await createAccount('export-owner', 'x', '=1+1');
  const foreign = await createAccount('export-other', 'instagram', 'Ajena');
  for (const id of [insta, foreign]) {
    await client`insert into account_metric_daily
      (social_account_id, date, followers, impressions, reach, engagements)
      values (${id}, '2026-03-01', 1000, 100, 50, 5), (${id}, '2026-02-28', 990, 80, null, 4)`;
  }
});

afterAll(async () => {
  await client`delete from "user" where email in (${OWNER}, ${OTHER})`;
  await client.end();
});

describe('GET /api/export/metrics', () => {
  it('downloads one row per owned account and day', async () => {
    const response = await GET(request('?from=2026-02-28&to=2026-03-02'));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="sm-dashboard-metricas-2026-02-28-2026-03-02.csv"',
    );
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes).trimEnd().split('\r\n')).toEqual([
      'fecha,red,cuenta,seguidores,impresiones,alcance,interacciones,tasa',
      '2026-02-28,Instagram,"Café ""Sol"", S.A.",990,80,,4,0.05',
      '2026-03-01,Instagram,"Café ""Sol"", S.A.",1000,100,50,5,0.1',
      '2026-03-02,Instagram,"Café ""Sol"", S.A.",,,,,',
      "2026-02-28,X,'=1+1,,,,,",
      "2026-03-01,X,'=1+1,,,,,",
      "2026-03-02,X,'=1+1,,,,,",
    ]);
  });

  it('applies the network filter', async () => {
    const range = '?from=2026-03-01&to=2026-03-02';
    expect(await csvLines(`${range}&platforms=x`)).toHaveLength(1 + 2);
    expect(await csvLines(`${range}&platforms=instagram,x`)).toHaveLength(1 + 4);
    expect(await csvLines(`${range}&platforms=tiktok`)).toHaveLength(1);
  });

  it('accepts 366 days and rejects 367', async () => {
    expect(await csvLines('?from=2025-03-01&to=2026-03-01&platforms=x')).toHaveLength(1 + 366);
    expect((await GET(request('?from=2025-02-28&to=2026-03-01'))).status).toBe(400);
  });

  it.each([
    '',
    '?from=2026-03-01',
    '?from=2026-02-30&to=2026-03-01',
    '?from=2026-03-02&to=2026-03-01',
    '?from=2026-03-01&to=2026-03-02&platforms=myspace',
    '?from=0000-01-01&to=0000-01-02',
    '?from=9999-12-30&to=9999-12-31',
    '?from=1999-12-31&to=2000-01-01',
    '?from=2099-12-31&to=2100-01-01',
    '?from=2026-03-01&to=2026-03-02&platforms=instagram&platforms=x',
    '?from=2026-02-28&from=2026-03-01&to=2026-03-02',
  ])('rejects the invalid query %j', async (query) => {
    const response = await GET(request(query));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: 'VALIDATION' } });
  });

  it('answers 401 without a session', async () => {
    vi.stubEnv('AUTH_MODE', 'cloudflare-access');
    vi.stubEnv('CF_ACCESS_TEAM_DOMAIN', 'https://team.cloudflareaccess.com');
    vi.stubEnv('CF_ACCESS_AUD', 'test-audience');
    vi.resetModules();
    const route = await import('@/app/api/export/metrics/route');
    const response = await route.GET(request('?from=2026-03-01&to=2026-03-02'));
    vi.unstubAllEnvs();
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: 'UNAUTHORIZED' } });
  });
});
