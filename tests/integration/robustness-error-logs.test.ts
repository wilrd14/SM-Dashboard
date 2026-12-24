import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  actAs,
  captureLogs,
  client,
  createUser,
  cronSecret,
  deleteUsers,
} from './helpers/robustness';

const CANARY = 'CANARY-4be1';
/** What `response.json()` throws on a malformed body: the message quotes a piece of it. */
function badJson(): never {
  JSON.parse(CANARY);
  throw new Error('unreachable');
}

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/navigation', () => ({ notFound: () => undefined }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('@/modules/metrics/sync-service', () => ({
  requestManualSync: async () => badJson(),
  runScheduledSync: async () => badJson(),
  syncAccount: async () => badJson(),
}));
vi.mock('@/modules/accounts/service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/modules/accounts/service')>()),
  disconnectAccount: async () => badJson(),
}));

const { syncAccountNow } = await import('@/modules/metrics/actions');
const { disconnectAccountAction } = await import('@/modules/accounts/actions');
const { completeConnect, startConnect } = await import('@/modules/accounts/connect-service');
const cronRoute = await import('@/app/api/cron/sync-metrics/route');
const { mockProvider } = await import('@/modules/providers/mock');
const { ProviderError } = await import('@/modules/providers/types');

const USER = 'robust-errors';
const accountId = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';

async function connect() {
  const start = await startConnect({ userId: USER, platform: 'mock' });
  if (!start.ok) throw new Error('Connect not started');
  const query = Object.fromEntries(new URL(start.data.authorizationUrl).searchParams);
  return completeConnect({
    userId: USER,
    platform: 'mock',
    query,
    cookieValue: start.data.cookieValue,
  });
}

beforeEach(async () => {
  vi.restoreAllMocks();
  actAs(await createUser(USER));
});

afterAll(async () => {
  await deleteUsers(USER);
  await client.end();
});

describe('an unexpected error is logged by name, without its message', () => {
  it.each([
    ['syncAccountNow', () => syncAccountNow({ accountId })],
    ['disconnectAccountAction', () => disconnectAccountAction({ accountId })],
    [
      'the cron route',
      () =>
        cronRoute.POST(
          new Request('http://localhost:3000/api/cron/sync-metrics', {
            method: 'POST',
            headers: { authorization: `Bearer ${cronSecret}` },
          }),
        ),
    ],
    ['the first sync after connecting', connect],
    [
      'the OAuth exchange',
      () => {
        vi.spyOn(mockProvider, 'exchangeCode').mockImplementation(async () => badJson());
        return connect();
      },
    ],
  ])('in %s', async (_label, action) => {
    const logs = await captureLogs(action);
    expect(logs).toContain('"reason":"SyntaxError"');
    expect(logs).not.toContain('CANARY');
  });

  it('but the exchange keeps the codes of a network error', async () => {
    vi.spyOn(mockProvider, 'exchangeCode').mockRejectedValue(
      new ProviderError('permanent', 'HTTP 400 error:invalid_grant'),
    );
    expect(await captureLogs(connect)).toContain('"reason":"HTTP 400 error:invalid_grant"');
  });
});
