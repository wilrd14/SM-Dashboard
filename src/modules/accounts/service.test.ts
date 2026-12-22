import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mockProvider } from '@/modules/providers/mock';
import { ProviderError, type SocialProvider } from '@/modules/providers/types';
import { encryptSecret } from '@/shared/lib/crypto';

import type { StoredTokens } from './types';

const repo = vi.hoisted(() => ({
  deleteAccountForUser: vi.fn(),
  getTokensForAccount: vi.fn(),
  listAccountsForUser: vi.fn(),
  saveRefreshedTokens: vi.fn(),
  setNeedsReauth: vi.fn(),
}));
const notify = vi.hoisted(() => vi.fn());
const provider = vi.hoisted(() => ({ current: undefined as SocialProvider | undefined }));

vi.mock('./repository', () => repo);
vi.mock('@/modules/notifications/service', () => ({ notify }));
vi.mock('@/modules/providers/registry', () => ({ getProvider: () => provider.current }));

// Set before the dynamic import: modules read the environment when they load.
process.env.DATABASE_URL ??= 'postgresql://sm_dashboard:sm_dashboard@localhost:5432/sm_dashboard';
process.env.APP_URL ??= 'http://localhost:3000';
process.env.TOKEN_ENCRYPTION_KEY ??= 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
process.env.CRON_SECRET ??= 'replace-with-a-long-random-string';

const service = await import('./service');

const now = new Date('2026-12-20T12:00:00Z');
const refreshTokens = vi.fn();

function stored(expiresInMs: number | null): StoredTokens {
  return {
    accountId: 'acc-1',
    userId: 'user-1',
    platform: 'mock',
    externalId: 'mock-demo',
    handle: 'demo',
    status: 'active',
    accessTokenEnc: encryptSecret('old-access'),
    refreshTokenEnc: encryptSecret('old-refresh'),
    tokenExpiresAt: expiresInMs === null ? null : new Date(now.getTime() + expiresInMs),
    scopes: ['metrics.read'],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  provider.current = { ...mockProvider, isConfigured: () => true, refreshTokens };
});

describe('accounts service', () => {
  it('lists accounts through the repository', async () => {
    repo.listAccountsForUser.mockResolvedValue([]);
    await expect(service.listAccounts('user-1')).resolves.toEqual([]);
    expect(repo.listAccountsForUser).toHaveBeenCalledWith('user-1');
  });

  it('encrypts tokens and leaves a missing refresh token as null', () => {
    const encrypted = service.encryptTokens({ accessToken: 'secret', scopes: ['a'] });
    expect(encrypted.accessTokenEnc).toMatch(/^v1:/);
    expect(encrypted.accessTokenEnc).not.toContain('secret');
    expect(encrypted).toMatchObject({ refreshTokenEnc: null, tokenExpiresAt: null, scopes: ['a'] });
  });

  it.each([
    ['auth', 'PROVIDER_AUTH'],
    ['rate_limited', 'RATE_LIMITED'],
    ['temporary', 'PROVIDER_TEMPORARY'],
    ['permanent', 'PROVIDER_PERMANENT'],
  ] as const)('maps provider error %s to %s', (kind, code) => {
    expect(service.providerErrorCode(new ProviderError(kind, 'x'))).toBe(code);
  });

  it('disconnects an own account and answers NOT_FOUND otherwise', async () => {
    repo.deleteAccountForUser.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await expect(service.disconnectAccount('user-1', 'acc-1')).resolves.toEqual({
      ok: true,
      data: undefined,
    });
    const missing = await service.disconnectAccount('user-1', 'acc-2');
    expect(missing).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });

  it('marks an account for reauth and notifies only when the status changes', async () => {
    repo.getTokensForAccount.mockResolvedValue(stored(null));
    repo.setNeedsReauth.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    await expect(service.markNeedsReauth('acc-1', 'revoked', 'old-access')).resolves.toMatchObject({
      ok: true,
    });
    await service.markNeedsReauth('acc-1', 'revoked', 'old-access');

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(
      'user-1',
      'account_needs_reauth',
      'La cuenta demo de Demo (mock) requiere reconexión.',
      '/accounts',
    );
  });

  it('does not mark an account whose tokens were replaced meanwhile', async () => {
    repo.getTokensForAccount.mockResolvedValue(stored(null));
    await service.markNeedsReauth('acc-1', 'revoked', 'older-access');
    expect(repo.setNeedsReauth).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('answers NOT_FOUND when marking an unknown account', async () => {
    repo.getTokensForAccount.mockResolvedValue(undefined);
    const result = await service.markNeedsReauth('missing', 'x', 'old-access');
    expect(result).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(repo.setNeedsReauth).not.toHaveBeenCalled();
  });
});

describe('getValidTokens', () => {
  it('returns the stored tokens when they do not expire within 5 minutes', async () => {
    repo.getTokensForAccount.mockResolvedValue(stored(10 * 60_000));
    const result = await service.getValidTokens('acc-1', now);
    expect(result).toMatchObject({
      ok: true,
      data: { accessToken: 'old-access', refreshToken: 'old-refresh' },
    });
    expect(refreshTokens).not.toHaveBeenCalled();
  });

  it('returns tokens without expiry as they are', async () => {
    repo.getTokensForAccount.mockResolvedValue(stored(null));
    await expect(service.getValidTokens('acc-1', now)).resolves.toMatchObject({ ok: true });
    expect(refreshTokens).not.toHaveBeenCalled();
  });

  it('refreshes tokens that expire in less than 5 minutes and stores them encrypted', async () => {
    repo.getTokensForAccount.mockResolvedValue(stored(4 * 60_000));
    const expiresAt = new Date(now.getTime() + 3_600_000);
    refreshTokens.mockResolvedValue({ accessToken: 'new-access', expiresAt, scopes: ['m'] });

    const result = await service.getValidTokens('acc-1', now);

    expect(result).toMatchObject({
      ok: true,
      data: { accessToken: 'new-access', refreshToken: 'old-refresh', expiresAt },
    });
    const [accountId, saved] = repo.saveRefreshedTokens.mock.calls[0] ?? [];
    expect(accountId).toBe('acc-1');
    expect(JSON.stringify(saved)).not.toContain('new-access');
  });

  it('moves the account to needs_reauth when the refresh fails with auth', async () => {
    repo.getTokensForAccount.mockResolvedValue(stored(-1000));
    repo.setNeedsReauth.mockResolvedValue(true);
    refreshTokens.mockRejectedValue(new ProviderError('auth', 'revoked'));

    const result = await service.getValidTokens('acc-1', now);

    expect(result).toMatchObject({ ok: false, error: { code: 'PROVIDER_AUTH' } });
    expect(repo.setNeedsReauth).toHaveBeenCalledWith('acc-1', expect.any(String));
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('keeps the status on a temporary refresh failure', async () => {
    repo.getTokensForAccount.mockResolvedValue(stored(0));
    refreshTokens.mockRejectedValue(new ProviderError('temporary', 'down'));
    const result = await service.getValidTokens('acc-1', now);
    expect(result).toMatchObject({ ok: false, error: { code: 'PROVIDER_TEMPORARY' } });
    expect(repo.setNeedsReauth).not.toHaveBeenCalled();
  });

  it('answers INTERNAL on an unexpected refresh error', async () => {
    repo.getTokensForAccount.mockResolvedValue(stored(0));
    refreshTokens.mockRejectedValue(new Error('boom'));
    const result = await service.getValidTokens('acc-1', now);
    expect(result).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
  });

  it('answers NOT_FOUND for an unknown account and PROVIDER_PERMANENT when unconfigured', async () => {
    repo.getTokensForAccount.mockResolvedValueOnce(undefined);
    expect(await service.getValidTokens('missing', now)).toMatchObject({
      error: { code: 'NOT_FOUND' },
    });

    repo.getTokensForAccount.mockResolvedValueOnce(stored(null));
    provider.current = undefined;
    expect(await service.getValidTokens('acc-1', now)).toMatchObject({
      error: { code: 'PROVIDER_PERMANENT' },
    });
  });
});
