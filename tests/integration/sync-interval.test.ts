import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { client, createAccount, createUser, deleteUsers, syncRuns } from './helpers/robustness';

const { requestManualSync, runScheduledSync } = await import('@/modules/metrics/sync-service');
const { listAccountsDueForSync } = await import('@/modules/metrics/write-repository');
const { mockProvider } = await import('@/modules/providers/mock');

const USER = 'sync-interval';
const HOUR = 3_600_000;

/** An account whose last run, with that result, was `hours` ago. */
async function syncedAgo(handle: string, hours: number, status: 'success' | 'error') {
  const at = new Date(Date.now() - hours * HOUR);
  const lastSyncedAt = status === 'success' ? at : undefined;
  const accountId = await createAccount(USER, handle, { lastSyncedAt });
  await client`insert into sync_run (social_account_id, trigger, status, started_at, finished_at)
    values (${accountId}, 'cron', ${status}, ${at}, ${at})`;
  return accountId;
}

beforeEach(async () => {
  await createUser(USER);
});

afterEach(() => {
  delete mockProvider.minSyncIntervalMs;
});

afterAll(async () => {
  await deleteUsers(USER);
  await client.end();
});

describe('minimum interval between scheduled syncs of a network', () => {
  it.each([
    ['the declared 24 h', 24 * HOUR, [1, 1, 2, 2]],
    ['6 h by default', undefined, [2, 2, 2, 2]],
  ])('is %s', async (_label, interval, expected) => {
    if (interval) mockProvider.minSyncIntervalMs = interval;
    const accountIds = [
      await syncedAgo('recent', 23, 'success'),
      await syncedAgo('failed-recently', 23, 'error'),
      await syncedAgo('due', 25, 'success'),
      await syncedAgo('failed-before', 25, 'error'),
    ];
    const never = await createAccount(USER, 'never');
    await runScheduledSync();

    const counted = await Promise.all(accountIds.map(async (id) => (await syncRuns(id)).length));
    expect(counted).toEqual(expected);
    expect(await syncRuns(never)).toHaveLength(1);
  });

  it('applies to each of two slow networks at once', async () => {
    const platforms = ['x', 'linkedin', 'mock'] as const;
    const accountIds: string[] = [];
    for (const platform of platforms) {
      const accountId = await syncedAgo(platform, 10, 'success');
      await client`update social_account set platform = ${platform} where id = ${accountId}`;
      accountIds.push(accountId);
    }
    const ago = (hours: number) => new Date(Date.now() - hours * HOUR);
    const dueWhenSlowFor = async (hours: number) => {
      const slower = (['x', 'linkedin'] as const).map((platform) => ({
        platform,
        before: ago(hours),
      }));
      const due = await listAccountsDueForSync(ago(6), 100, slower);
      return platforms.filter((_platform, index) => due.includes(accountIds[index] ?? ''));
    };
    expect(await dueWhenSlowFor(23)).toEqual(['mock']);
    expect(await dueWhenSlowFor(9)).toEqual(['x', 'linkedin', 'mock']);
  });

  it('does not limit a manual sync', async () => {
    mockProvider.minSyncIntervalMs = 24 * HOUR;
    const accountId = await syncedAgo('manual', 1, 'success');
    expect((await requestManualSync(USER, accountId)).ok).toBe(true);
  });
});
