import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mockProvider } from '@/modules/providers/mock';
import { NoAccountsError } from '@/modules/providers/errors';
import {
  ProviderError,
  type AuthorizedAccount,
  type SocialProvider,
} from '@/modules/providers/types';

import type { SocialAccountView } from './types';

const repo = vi.hoisted(() => ({
  findAccountForUser: vi.fn(),
  reconnectAccount: vi.fn(),
  upsertConnectedAccount: vi.fn(),
}));
const registry = vi.hoisted(() => ({ provider: undefined as SocialProvider | undefined }));
const sync = vi.hoisted(() => ({ syncAccount: vi.fn() }));

vi.mock('./repository', () => repo);
vi.mock('@/modules/metrics/sync-service', () => sync);
vi.mock('@/modules/notifications/service', () => ({ notify: vi.fn() }));
vi.mock('@/modules/providers/registry', () => ({ getProvider: () => registry.provider }));

// Set before the dynamic import: modules read the environment when they load.
process.env.DATABASE_URL ??= 'postgresql://sm_dashboard:sm_dashboard@localhost:5432/sm_dashboard';
// Fixed, because the tests compare whole URLs.
process.env.APP_URL = 'http://localhost:3000';
process.env.TOKEN_ENCRYPTION_KEY ??= 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
process.env.CRON_SECRET ??= 'replace-with-a-long-random-string';

const { accountsUrl, completeConnect, redirectUriFor, startConnect } =
  await import('./connect-service');

const ACCOUNT_ID = '8a1f2f4e-1d3c-4b5a-9e6f-7a8b9c0d1e2f';
const exchangeCode = vi.fn<SocialProvider['exchangeCode']>();

const INVALID: AuthorizedAccount = {
  tokens: { accessToken: 'a', scopes: [] },
  profile: { externalId: '', handle: 'h', displayName: 'd', profileUrl: 'not-a-url' },
};

function page(name: string): AuthorizedAccount {
  return {
    tokens: { accessToken: `token-${name}`, scopes: [] },
    profile: {
      externalId: `mock-${name}`,
      handle: name,
      displayName: name,
      profileUrl: `https://example.com/mock/${name}`,
    },
  };
}

function account(overrides: Partial<SocialAccountView> = {}): SocialAccountView {
  return {
    id: ACCOUNT_ID,
    platform: 'mock',
    externalId: 'mock-demo',
    handle: 'demo',
    displayName: 'Demo',
    avatarUrl: null,
    profileUrl: 'https://example.com/mock/demo',
    status: 'needs_reauth',
    lastSyncedAt: null,
    lastManualSyncAt: null,
    createdAt: new Date(),
    ...overrides,
  };
}

async function started(accountId?: string) {
  const result = await startConnect({ userId: 'user-1', platform: 'mock', accountId });
  if (!result.ok) throw new Error(result.error);
  const url = new URL(result.data.authorizationUrl);
  return {
    cookieValue: result.data.cookieValue,
    query: { code: url.searchParams.get('code') ?? '', state: url.searchParams.get('state') ?? '' },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  exchangeCode.mockImplementation((input) => mockProvider.exchangeCode(input));
  registry.provider = { ...mockProvider, isConfigured: () => true, exchangeCode };
  repo.upsertConnectedAccount.mockResolvedValue(ACCOUNT_ID);
  repo.reconnectAccount.mockResolvedValue(true);
});

describe('startConnect', () => {
  it('builds the authorization URL with a fixed redirect URI and a sealed cookie', async () => {
    const result = await startConnect({ userId: 'user-1', platform: 'mock' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const url = new URL(result.data.authorizationUrl);
    expect(url.origin + url.pathname).toBe(redirectUriFor('mock'));
    expect(redirectUriFor('mock')).toBe('http://localhost:3000/api/connect/mock/callback');
    expect(result.data.cookieValue).toMatch(/^v1\./);
  });

  it.each(['unknown', 'x'])('answers not_configured for %s', async (platform) => {
    registry.provider = undefined;
    const result = await startConnect({ userId: 'user-1', platform });
    expect(result).toEqual({ ok: false, error: 'not_configured' });
  });

  it('answers not_configured when the adapter has no credentials', async () => {
    registry.provider = { ...mockProvider, isConfigured: () => false };
    expect(await startConnect({ userId: 'user-1', platform: 'mock' })).toEqual({
      ok: false,
      error: 'not_configured',
    });
  });

  it('answers not_found when reconnecting an account that is not the user’s', async () => {
    repo.findAccountForUser.mockResolvedValue(undefined);
    const result = await startConnect({
      userId: 'user-1',
      platform: 'mock',
      accountId: ACCOUNT_ID,
    });
    expect(result).toEqual({ ok: false, error: 'not_found' });
  });
});

describe('completeConnect', () => {
  it('creates the account with encrypted tokens', async () => {
    const flow = await started();
    const result = await completeConnect({ userId: 'user-1', platform: 'mock', ...flow });

    expect(result).toEqual({ ok: true, data: { accountId: ACCOUNT_ID } });
    const saved = repo.upsertConnectedAccount.mock.calls[0]?.[0];
    expect(saved.profile.externalId).toBe('mock-demo');
    expect(saved.tokens.accessTokenEnc).toMatch(/^v1:/);
    expect(JSON.stringify(saved.tokens)).not.toContain('mock-access-demo');
    expect(exchangeCode.mock.calls[0]?.[0].codeVerifier).toHaveLength(43);
    expect(sync.syncAccount).toHaveBeenCalledWith(ACCOUNT_ID, 'connect');
  });

  it('keeps the account connected when the first sync crashes', async () => {
    sync.syncAccount.mockRejectedValueOnce(new Error('database down'));
    const flow = await started();
    const result = await completeConnect({ userId: 'user-1', platform: 'mock', ...flow });
    expect(result).toEqual({ ok: true, data: { accountId: ACCOUNT_ID } });
  });

  it.each([
    ['a different state', { state: 'forged' }],
    ['a missing state', { state: undefined }],
  ])('answers oauth_state for %s and writes nothing', async (_label, change) => {
    const flow = await started();
    const query = { ...flow.query, ...change };
    const clean = Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined));
    const result = await completeConnect({
      userId: 'user-1',
      platform: 'mock',
      cookieValue: flow.cookieValue,
      query: clean as Record<string, string>,
    });
    expect(result).toEqual({ ok: false, error: 'oauth_state' });
    expect(exchangeCode).not.toHaveBeenCalled();
    expect(repo.upsertConnectedAccount).not.toHaveBeenCalled();
    expect(sync.syncAccount).not.toHaveBeenCalled();
  });

  it('answers oauth_state when the cookie is missing', async () => {
    const flow = await started();
    const result = await completeConnect({
      userId: 'user-1',
      platform: 'mock',
      query: flow.query,
      cookieValue: undefined,
    });
    expect(result).toEqual({ ok: false, error: 'oauth_state' });
  });

  it('answers oauth_denied when the user cancels at the network', async () => {
    const flow = await started();
    const result = await completeConnect({
      userId: 'user-1',
      platform: 'mock',
      cookieValue: flow.cookieValue,
      query: { state: flow.query.state, error: 'access_denied' },
    });
    expect(result).toEqual({ ok: false, error: 'oauth_denied' });
    expect(exchangeCode).not.toHaveBeenCalled();
  });

  it('answers oauth_failed when the exchange throws or returns an invalid profile', async () => {
    const flow = await started();
    exchangeCode.mockRejectedValueOnce(new Error('network down'));
    expect(await completeConnect({ userId: 'user-1', platform: 'mock', ...flow })).toEqual({
      ok: false,
      error: 'oauth_failed',
    });

    exchangeCode.mockResolvedValueOnce([INVALID]);
    expect(await completeConnect({ userId: 'user-1', platform: 'mock', ...flow })).toEqual({
      ok: false,
      error: 'oauth_failed',
    });
    expect(repo.upsertConnectedAccount).not.toHaveBeenCalled();
  });

  it.each([
    ['provider_temporary', new ProviderError('temporary', 'private text')],
    ['provider_temporary', new ProviderError('rate_limited', 'private text')],
    ['provider_rejected', new ProviderError('auth', 'private text')],
    ['provider_rejected', new ProviderError('permanent', 'private text')],
    ['no_accounts', new NoAccountsError('private text')],
  ])('answers %s when the exchange fails with %o', async (code, error) => {
    const flow = await started();
    exchangeCode.mockRejectedValueOnce(error);
    expect(await completeConnect({ userId: 'user-1', platform: 'mock', ...flow })).toEqual({
      ok: false,
      error: code,
    });
    expect(repo.upsertConnectedAccount).not.toHaveBeenCalled();
  });

  it('answers no_accounts when the network returns none', async () => {
    const flow = await started();
    exchangeCode.mockResolvedValueOnce([]);
    expect(await completeConnect({ userId: 'user-1', platform: 'mock', ...flow })).toEqual({
      ok: false,
      error: 'no_accounts',
    });
    expect(sync.syncAccount).not.toHaveBeenCalled();
  });

  it('answers oauth_failed when no account is saved', async () => {
    const flow = await started();
    const failed = { ok: false, error: 'oauth_failed' };
    repo.upsertConnectedAccount.mockRejectedValueOnce(new Error('database down'));
    expect(await completeConnect({ userId: 'user-1', platform: 'mock', ...flow })).toEqual(failed);
    expect(sync.syncAccount).not.toHaveBeenCalled();
  });

  it('connects the rest when one account is invalid, is not saved or fails to sync', async () => {
    exchangeCode.mockResolvedValueOnce([INVALID, page('unsaved'), page('unsynced'), page('fine')]);
    repo.upsertConnectedAccount
      .mockRejectedValueOnce(new Error('database down'))
      .mockResolvedValueOnce('unsynced-id')
      .mockResolvedValueOnce('fine-id');
    sync.syncAccount.mockRejectedValueOnce(new Error('sync crashed'));
    const flow = await started();
    const result = await completeConnect({ userId: 'user-1', platform: 'mock', ...flow });

    expect(result).toEqual({ ok: true, data: { accountId: 'unsynced-id' } });
    expect(sync.syncAccount.mock.calls).toEqual([
      ['unsynced-id', 'connect'],
      ['fine-id', 'connect'],
    ]);
  });

  it('reconnects the same account', async () => {
    repo.findAccountForUser.mockResolvedValue(account());
    const flow = await started(ACCOUNT_ID);
    const result = await completeConnect({ userId: 'user-1', platform: 'mock', ...flow });

    expect(result).toEqual({ ok: true, data: { accountId: ACCOUNT_ID } });
    expect(repo.reconnectAccount.mock.calls[0]?.[0]).toMatchObject({
      userId: 'user-1',
      accountId: ACCOUNT_ID,
    });
    expect(repo.upsertConnectedAccount).not.toHaveBeenCalled();
  });

  it('refuses to reconnect onto a different external account', async () => {
    repo.findAccountForUser
      .mockResolvedValueOnce(account())
      .mockResolvedValueOnce(account({ externalId: 'mock-someone-else' }));
    const flow = await started(ACCOUNT_ID);
    const result = await completeConnect({ userId: 'user-1', platform: 'mock', ...flow });
    expect(result).toEqual({ ok: false, error: 'account_mismatch' });
    expect(repo.reconnectAccount).not.toHaveBeenCalled();
  });

  it('answers not_found when the account disappeared before the callback', async () => {
    repo.findAccountForUser.mockResolvedValueOnce(account()).mockResolvedValueOnce(undefined);
    const flow = await started(ACCOUNT_ID);
    const result = await completeConnect({ userId: 'user-1', platform: 'mock', ...flow });
    expect(result).toEqual({ ok: false, error: 'not_found' });
  });

  it('builds /accounts redirect URLs on APP_URL', () => {
    expect(accountsUrl({ error: 'oauth_state' }).toString()).toBe(
      'http://localhost:3000/accounts?error=oauth_state',
    );
  });
});
