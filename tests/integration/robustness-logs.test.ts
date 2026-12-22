import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  captureLogs,
  client,
  createAccount,
  createUser,
  deleteUsers,
  syncRuns,
} from './helpers/robustness';

const { runScheduledSync } = await import('@/modules/metrics/sync-service');
const { providerFetch } = await import('@/modules/providers/http');
const { mockProvider } = await import('@/modules/providers/mock');
const { ProviderError } = await import('@/modules/providers/types');

const USER = 'robust-logs';
const ACCESS = 'ACCESS-7f3a9c-canary';
const REFRESH = 'REFRESH-51be02-canary';
const RENEWED = 'RENEWED-c08d44-canary';
const CAPTION = 'CAPTION-e219aa-canary lanzamiento secreto';
const SECRETS = [ACCESS, REFRESH, RENEWED, CAPTION];
let accountId = '';

function leaked(logs: string): string[] {
  return SECRETS.filter((secret) => logs.includes(secret));
}

/** The mock network returns one post with this caption. */
function publish(caption: string): void {
  vi.spyOn(mockProvider, 'fetchRecentPosts').mockResolvedValue([
    {
      externalId: 'canary-post',
      publishedAt: new Date(),
      caption,
      permalink: 'https://example.com/p/canary',
      mediaType: 'text',
      metrics: { likes: 1 },
    },
  ]);
}

beforeEach(async () => {
  await createUser(USER);
  accountId = await createAccount(USER, 'logged', { accessToken: ACCESS, refreshToken: REFRESH });
  publish(CAPTION);
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await deleteUsers(USER);
  await client.end();
});

describe('logs written during a sync', () => {
  it('have no tokens or captions when it succeeds after renewing the tokens', async () => {
    await client`update social_account set token_expires_at = now() where id = ${accountId}`;
    const refresh = vi.spyOn(mockProvider, 'refreshTokens').mockResolvedValue({
      accessToken: RENEWED,
      refreshToken: REFRESH,
      expiresAt: new Date(Date.now() + 3_600_000),
      scopes: [],
    });
    const logs = await captureLogs(() => runScheduledSync());

    expect(logs).toContain('"result":"success"');
    expect(leaked(logs)).toEqual([]);
    // The secrets really went through the run.
    expect(refresh).toHaveBeenCalledWith(expect.objectContaining({ accessToken: ACCESS }));
    const [post] = await client`select caption from external_post
      where social_account_id = ${accountId}`;
    expect(post?.caption).toBe(CAPTION);
  });

  it.each(['auth', 'temporary', 'permanent', 'rate_limited'] as const)(
    'have no tokens or captions on a provider %s error',
    async (kind) => {
      vi.spyOn(mockProvider, 'fetchRecentPosts').mockRejectedValue(
        new ProviderError(kind, `Network said ${kind}`),
      );
      const logs = await captureLogs(() => runScheduledSync());
      expect(logs).toContain('"result":"error"');
      expect(leaked(logs)).toEqual([]);
    },
  );
});

describe('a network error that repeats the token', () => {
  let logs = '';

  beforeEach(async () => {
    vi.spyOn(mockProvider, 'fetchDailyMetrics').mockImplementation(async (tokens) => {
      const body = `{"error":{"message":"Malformed access token ${tokens.accessToken}"}}`;
      const fetchImpl = async () => new Response(body, { status: 400 });
      await providerFetch('https://network.example/metrics', undefined, { fetchImpl });
      return [];
    });
    logs = await captureLogs(() => runScheduledSync());
  });

  it('leaves the run in error', async () => {
    expect(logs).toContain('"result":"error"');
    expect(await syncRuns(accountId)).toMatchObject([{ error_code: 'PROVIDER_PERMANENT' }]);
  });

  // DEFECT (high once a real network adapter exists, RNF-08): providerFetch copies the start of
  // the response body into the error message, and the logger only redacts by field name.
  it.fails('does not write the token to the logs', () => {
    expect(leaked(logs)).toEqual([]);
  });

  // DEFECT (same cause, RNF-01): the plain token also ends up in the database.
  it.fails('does not store the token in sync_run', async () => {
    expect((await syncRuns(accountId))[0]?.error_message).not.toContain(ACCESS);
  });
});

describe('a post the database rejects', () => {
  let logs = '';
  let summary: unknown;

  beforeEach(async () => {
    // PostgreSQL text cannot hold a NUL character.
    publish(`${CAPTION}\u0000`);
    logs = await captureLogs(async () => {
      summary = await runScheduledSync();
    });
  });

  it('counts as a failed account and is logged', async () => {
    expect(summary).toEqual({ processed: 1, succeeded: 0, failed: 1 });
    expect(logs).toContain('"level":"error"');
    expect(await syncRuns(accountId)).toHaveLength(1);
  });

  // DEFECT (high, RNF-08): Drizzle puts the query parameters in the error message and that
  // message is logged as `reason`, so a failed insert writes the captions to the logs.
  it.fails('does not write the caption to the logs', () => {
    expect(leaked(logs)).toEqual([]);
  });

  // DEFECT (medium, RF-04): that message carries the NUL into `sync_run.error_message`, so
  // closing the run fails too. It stays in `running` and the owner gets no notification.
  it.fails('closes the run as error', async () => {
    expect(await syncRuns(accountId)).toMatchObject([{ status: 'error' }]);
  });
});
