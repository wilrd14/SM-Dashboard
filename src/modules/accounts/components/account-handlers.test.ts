import { beforeEach, describe, expect, it, vi } from 'vitest';

import { appError, type ErrorCode } from '@/shared/lib/errors';
import { es } from '@/shared/lib/i18n/es';
import { err, ok } from '@/shared/lib/result';

const toastMock = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
}));

const syncAccountNowMock = vi.hoisted(() => vi.fn());
const disconnectAccountActionMock = vi.hoisted(() => vi.fn());

vi.mock('@/shared/ui/toast', () => ({ toast: toastMock }));
vi.mock('@/modules/metrics/actions', () => ({ syncAccountNow: syncAccountNowMock }));
vi.mock('@/modules/accounts/actions', () => ({
  disconnectAccountAction: disconnectAccountActionMock,
}));

const { handleSyncAccount, handleDisconnectAccount } = await import('./account-handlers');

beforeEach(() => {
  vi.clearAllMocks();
});

describe('handleSyncAccount', () => {
  it('shows success toast and calls onDone when sync succeeds', async () => {
    syncAccountNowMock.mockResolvedValueOnce(ok({ runId: 'run-1' }));
    const onDone = vi.fn();

    const result = await handleSyncAccount('acc-1', onDone);

    expect(syncAccountNowMock).toHaveBeenCalledWith({ accountId: 'acc-1' });
    expect(toastMock.success).toHaveBeenCalledWith(es.accounts.toasts.syncSuccess);
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(result).toBe(true);
  });

  it.each<ErrorCode>([
    'RATE_LIMITED',
    'NOT_FOUND',
    'VALIDATION',
    'PROVIDER_AUTH',
    'PROVIDER_TEMPORARY',
    'PROVIDER_PERMANENT',
    'UNAUTHORIZED',
    'CONFLICT',
    'INTERNAL',
  ])('shows the Spanish toast for %s error', async (code) => {
    syncAccountNowMock.mockResolvedValueOnce(err(appError(code, 'technical details')));
    const onDone = vi.fn();

    const result = await handleSyncAccount('acc-1', onDone);

    expect(toastMock.error).toHaveBeenCalledWith(es.accounts.toasts.syncErrors[code]);
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(result).toBe(false);
  });

  it('shows internal error toast if the action rejects unexpectedly', async () => {
    syncAccountNowMock.mockRejectedValueOnce(new Error('network down'));
    const onDone = vi.fn();

    const result = await handleSyncAccount('acc-1', onDone);

    expect(toastMock.error).toHaveBeenCalledWith(es.accounts.toasts.syncErrors.INTERNAL);
    expect(onDone).not.toHaveBeenCalled();
    expect(result).toBe(false);
  });
});

describe('handleDisconnectAccount', () => {
  it('shows success toast and returns true when disconnect succeeds', async () => {
    disconnectAccountActionMock.mockResolvedValueOnce(ok(undefined));
    const onDone = vi.fn();

    const result = await handleDisconnectAccount('acc-1', onDone);

    expect(disconnectAccountActionMock).toHaveBeenCalledWith({ accountId: 'acc-1' });
    expect(toastMock.success).toHaveBeenCalledWith(es.accounts.toasts.disconnected);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(result).toBe(true);
  });

  it('shows error toast and returns false when disconnect fails', async () => {
    disconnectAccountActionMock.mockResolvedValueOnce(err(appError('NOT_FOUND', 'missing')));
    const onDone = vi.fn();

    const result = await handleDisconnectAccount('acc-1', onDone);

    expect(toastMock.error).toHaveBeenCalledWith(es.accounts.toasts.disconnectError);
    expect(onDone).not.toHaveBeenCalled();
    expect(result).toBe(false);
  });
});
