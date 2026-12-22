import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import {
  client,
  createAccount,
  createUser,
  cronSecret,
  deleteUsers,
  syncRuns,
} from './helpers/robustness';

const cronRoute = await import('@/app/api/cron/sync-metrics/route');

const USER = 'robust-cron';
const URL_BASE = 'http://localhost:3000/api/cron/sync-metrics';
const lastChar = cronSecret.at(-1) === 'x' ? 'y' : 'x';
const firstChar = cronSecret.at(0) === 'x' ? 'y' : 'x';
let accountId = '';

beforeEach(async () => {
  await createUser(USER);
  accountId = await createAccount(USER, 'cron-guard');
});

afterAll(async () => {
  await deleteUsers(USER);
  await client.end();
});

describe('cron secret', () => {
  it.each<[string, Record<string, string>, string?]>([
    ['no header', {}],
    ['an empty header', { authorization: '' }],
    ['the scheme alone', { authorization: 'Bearer' }],
    ['the literal undefined', { authorization: 'Bearer undefined' }],
    ['the secret without scheme', { authorization: cronSecret }],
    ['another scheme', { authorization: `Basic ${cronSecret}` }],
    [
      'the last character changed',
      { authorization: `Bearer ${cronSecret.slice(0, -1)}${lastChar}` },
    ],
    ['the first character changed', { authorization: `Bearer ${firstChar}${cronSecret.slice(1)}` }],
    ['the last character missing', { authorization: `Bearer ${cronSecret.slice(0, -1)}` }],
    ['one character more', { authorization: `Bearer ${cronSecret}x` }],
    ['the secret twice', { authorization: `Bearer ${cronSecret}, Bearer ${cronSecret}` }],
    ['the secret in another header', { 'x-cron-secret': cronSecret }],
    ['the secret in a cookie', { cookie: `CRON_SECRET=${cronSecret}` }],
    ['the secret in the URL', {}, `?secret=${encodeURIComponent(cronSecret)}`],
  ])('answers 401 with %s and syncs nothing', async (_label, headers, query = '') => {
    for (const method of ['GET', 'POST'] as const) {
      const response = await cronRoute[method](new Request(URL_BASE + query, { method, headers }));
      const body = await response.text();
      expect(response.status).toBe(401);
      expect(JSON.parse(body)).toMatchObject({ error: { code: 'UNAUTHORIZED' } });
      expect(body).not.toContain(cronSecret);
    }
    expect(await syncRuns(accountId)).toEqual([]);
  });

  it('accepts the exact secret, so the account above really was due', async () => {
    const headers = { authorization: `Bearer ${cronSecret}` };
    const response = await cronRoute.POST(new Request(URL_BASE, { method: 'POST', headers }));
    expect(response.status).toBe(200);
    expect(await syncRuns(accountId)).toMatchObject([{ status: 'success' }]);
  });
});
