import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mockProvider } from '@/modules/providers/mock';
import { ProviderError, type SocialProvider } from '@/modules/providers/types';

import type * as ReadRepository from './repository';
import type * as DataRepository from './sync-data-repository';
import type * as WriteRepository from './write-repository';

const repo = vi.hoisted(() => ({
  claimManualSync: vi.fn<typeof WriteRepository.claimManualSync>(),
  closeStaleSyncRuns: vi.fn<typeof WriteRepository.closeStaleSyncRuns>(),
  findSyncTarget: vi.fn<typeof WriteRepository.findSyncTarget>(),
  finishSyncRun: vi.fn<typeof WriteRepository.finishSyncRun>(),
  getLastDaysRange: vi.fn<typeof ReadRepository.getLastDaysRange>(),
  isRunOpen: vi.fn<typeof WriteRepository.isRunOpen>(),
  listAccountsDueForSync: vi.fn<typeof WriteRepository.listAccountsDueForSync>(),
  markSynced: vi.fn<typeof DataRepository.markSynced>(),
  releaseManualSync: vi.fn<typeof WriteRepository.releaseManualSync>(),
  startSyncRun: vi.fn<typeof WriteRepository.startSyncRun>(),
  upsertDailyMetrics: vi.fn<typeof DataRepository.upsertDailyMetrics>(),
  upsertPostsWithSnapshots: vi.fn<typeof DataRepository.upsertPostsWithSnapshots>(),
}));
const accounts = vi.hoisted(() => ({
  getValidTokens: vi.fn(),
  markNeedsReauth: vi.fn(),
  providerErrorCode: (error: { kind: string }) =>
    error.kind === 'auth' ? 'PROVIDER_AUTH' : 'PROVIDER_PERMANENT',
}));
const notifications = vi.hoisted(() => ({ notify: vi.fn() }));
const registry = vi.hoisted(() => ({ provider: undefined as SocialProvider | undefined }));

vi.mock('./repository', () => repo);
vi.mock('./write-repository', () => repo);
vi.mock('./sync-data-repository', () => repo);
vi.mock('@/modules/accounts/service', () => accounts);
vi.mock('@/modules/notifications/service', () => notifications);
vi.mock('@/modules/providers/registry', () => ({
  getProvider: () => registry.provider,
  listProviders: () => [registry.provider],
}));

process.env.DATABASE_URL ??= 'postgresql://sm_dashboard:sm_dashboard@localhost:5432/sm_dashboard';
process.env.APP_URL ??= 'http://localhost:3000';
process.env.TOKEN_ENCRYPTION_KEY ??= 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
process.env.CRON_SECRET ??= 'replace-with-a-long-random-string';

const { postEngagements, requestManualSync, runScheduledSync, syncAccount } =
  await import('./sync-service');

const ACCOUNT_ID = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const NOW = new Date('2026-12-20T10:00:00Z');
const TOKENS = { accessToken: 'mock-access-demo', scopes: [] };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  registry.provider = mockProvider;
  repo.findSyncTarget.mockResolvedValue({
    id: ACCOUNT_ID,
    userId: 'user-1',
    platform: 'mock',
    externalId: 'mock-demo',
    handle: 'demo',
    lastSyncedAt: null,
  });
  repo.startSyncRun.mockResolvedValue({ runId: 'run-1', opened: true });
  repo.isRunOpen.mockResolvedValue(true);
  // The user of these tests is in UTC.
  repo.getLastDaysRange.mockImplementation(async (_userId, days, now = new Date()) => {
    const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);
    return { from: isoDay(now.getTime() - (days - 1) * 86_400_000), to: isoDay(now.getTime()) };
  });
  accounts.getValidTokens.mockResolvedValue({ ok: true, data: TOKENS });
});

describe('postEngagements', () => {
  it('adds likes, comments, shares and saves, and is null when none is reported', () => {
    expect(postEngagements({ likes: 3, comments: 2, shares: 1, saves: 4, views: 99 })).toBe(10);
    expect(postEngagements({ likes: 3 })).toBe(3);
    expect(postEngagements({ views: 5 })).toBeNull();
  });
});

describe('syncAccount', () => {
  it('fetches 90 days on the first sync and 7 days of metrics right after it', async () => {
    const fetchDailyMetrics = vi.spyOn(mockProvider, 'fetchDailyMetrics');
    await syncAccount(ACCOUNT_ID, 'connect', NOW);
    expect(fetchDailyMetrics.mock.calls[0]?.slice(2)).toEqual(['2026-09-22', '2026-12-20']);

    repo.findSyncTarget.mockResolvedValueOnce({
      id: ACCOUNT_ID,
      userId: 'user-1',
      platform: 'mock',
      externalId: 'mock-demo',
      handle: 'demo',
      lastSyncedAt: NOW,
    });
    await syncAccount(ACCOUNT_ID, 'cron', NOW);
    expect(fetchDailyMetrics.mock.calls[1]?.slice(2)).toEqual(['2026-12-14', '2026-12-20']);
    expect(repo.markSynced).toHaveBeenCalledWith(ACCOUNT_ID, 'run-1', NOW);
    fetchDailyMetrics.mockRestore();
  });

  it.each([
    ['a clock behind the last sync', -1, 7, 30],
    ['30 h', 1.25, 8, 30],
    ['10 days', 10, 17, 30],
    ['40 days', 40, 47, 47],
    ['200 days', 200, 90, 90],
  ])('goes back to the last sync and 7 days more after %s', async (_label, gap, metrics, posts) => {
    const day = 86_400_000;
    const target = await repo.findSyncTarget(ACCOUNT_ID);
    if (!target) throw new Error('No sync target');
    const lastSyncedAt = new Date(NOW.getTime() - gap * day);
    repo.findSyncTarget.mockResolvedValueOnce({ ...target, lastSyncedAt });
    const fetchRecentPosts = vi.spyOn(mockProvider, 'fetchRecentPosts');
    await syncAccount(ACCOUNT_ID, 'cron', NOW);
    expect(repo.getLastDaysRange).toHaveBeenCalledWith('user-1', metrics, NOW);
    expect(fetchRecentPosts.mock.calls[0]?.[2]).toEqual(new Date(NOW.getTime() - posts * day));
    fetchRecentPosts.mockRestore();
  });

  it('answers NOT_FOUND without opening a run when the account does not exist', async () => {
    repo.findSyncTarget.mockResolvedValueOnce(undefined);
    const result = await syncAccount(ACCOUNT_ID, 'cron', NOW);
    expect(!result.ok && result.error.code).toBe('NOT_FOUND');
    expect(repo.startSyncRun).not.toHaveBeenCalled();
  });

  it('does nothing when another run covers the request', async () => {
    repo.startSyncRun.mockResolvedValueOnce({ runId: 'other-run', opened: false });
    expect(await syncAccount(ACCOUNT_ID, 'cron', NOW)).toEqual({
      ok: true,
      data: { runId: 'other-run', skipped: true },
    });
    expect(accounts.getValidTokens).not.toHaveBeenCalled();
    expect(repo.finishSyncRun).not.toHaveBeenCalled();
    expect(notifications.notify).not.toHaveBeenCalled();
  });

  it('fails the run with the token error code and notifies', async () => {
    accounts.getValidTokens.mockResolvedValueOnce({
      ok: false,
      error: { code: 'PROVIDER_TEMPORARY', message: 'Token refresh failed' },
    });
    const result = await syncAccount(ACCOUNT_ID, 'cron', NOW);
    expect(!result.ok && result.error.code).toBe('PROVIDER_TEMPORARY');
    expect(repo.finishSyncRun).toHaveBeenCalledWith('run-1', {
      status: 'error',
      errorCode: 'PROVIDER_TEMPORARY',
      errorMessage: 'Token refresh failed',
    });
    expect(notifications.notify).toHaveBeenCalledWith(
      'user-1',
      'sync_failed',
      expect.stringContaining('demo'),
      `/accounts/${ACCOUNT_ID}`,
    );
  });

  it('marks the account for reauthentication on a provider auth error', async () => {
    registry.provider = {
      ...mockProvider,
      fetchDailyMetrics: async () => {
        throw new ProviderError('auth', 'token revoked');
      },
    };
    const result = await syncAccount(ACCOUNT_ID, 'cron', NOW);
    expect(!result.ok && result.error.code).toBe('PROVIDER_AUTH');
    expect(accounts.markNeedsReauth).toHaveBeenCalledWith(
      ACCOUNT_ID,
      'token revoked',
      TOKENS.accessToken,
    );
    expect(notifications.notify).not.toHaveBeenCalled();
  });

  it('still closes the run when the owner cannot be notified', async () => {
    repo.upsertDailyMetrics.mockRejectedValueOnce(new Error('deadlock'));
    notifications.notify.mockRejectedValueOnce(new Error('insert failed'));
    await expect(syncAccount(ACCOUNT_ID, 'cron', NOW)).rejects.toThrow('insert failed');
    expect(repo.finishSyncRun).toHaveBeenCalledWith('run-1', {
      status: 'error',
      errorCode: 'INTERNAL',
      errorMessage: 'Error',
    });
  });

  it('maps an unexpected error to INTERNAL', async () => {
    repo.upsertDailyMetrics.mockRejectedValueOnce(new Error('deadlock'));
    const result = await syncAccount(ACCOUNT_ID, 'cron', NOW);
    expect(!result.ok && result.error.code).toBe('INTERNAL');
    expect(repo.markSynced).not.toHaveBeenCalled();
  });
});

describe('runScheduledSync', () => {
  it('asks for accounts not synced in 6 h, at most 25, and survives a crash', async () => {
    repo.listAccountsDueForSync.mockResolvedValue(['a', 'b', 'c']);
    repo.findSyncTarget.mockRejectedValueOnce(new Error('connection reset'));
    repo.startSyncRun.mockResolvedValueOnce({ runId: 'other-run', opened: false });
    const summary = await runScheduledSync(NOW);

    expect(repo.listAccountsDueForSync).toHaveBeenCalledWith(
      new Date('2026-12-20T04:00:00Z'),
      25,
      [],
    );
    expect(summary).toEqual({ processed: 3, succeeded: 1, skipped: 1, failed: 1 });
  });
});

describe('requestManualSync', () => {
  it('claims a 5 minute window and maps the outcomes', async () => {
    repo.claimManualSync.mockResolvedValueOnce('rate_limited');
    const limited = await requestManualSync('user-1', ACCOUNT_ID, NOW);
    expect(!limited.ok && limited.error.code).toBe('RATE_LIMITED');
    expect(repo.claimManualSync).toHaveBeenCalledWith(
      'user-1',
      ACCOUNT_ID,
      NOW,
      new Date('2026-12-20T09:55:00Z'),
    );

    repo.claimManualSync.mockResolvedValueOnce('not_found');
    const missing = await requestManualSync('user-1', ACCOUNT_ID, NOW);
    expect(!missing.ok && missing.error.code).toBe('NOT_FOUND');

    repo.claimManualSync.mockResolvedValueOnce('claimed');
    expect(await requestManualSync('user-1', ACCOUNT_ID, NOW)).toEqual({
      ok: true,
      data: { runId: 'run-1' },
    });
    expect(repo.startSyncRun).toHaveBeenCalledWith(ACCOUNT_ID, 'manual', NOW);
  });
});
