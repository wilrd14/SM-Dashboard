import { disconnectAccountAction } from '@/modules/accounts/actions';
import { syncAccountNow } from '@/modules/metrics/actions';
import { es } from '@/shared/lib/i18n/es';
import { toast } from '@/shared/ui/toast';

import { syncErrorMessage } from './format';

/** Calls `syncAccountNow`, shows the localized toast, and notifies the caller to refresh. */
export async function handleSyncAccount(accountId: string, onDone: () => void): Promise<boolean> {
  try {
    const result = await syncAccountNow({ accountId });
    if (result.ok) {
      toast.success(es.accounts.toasts.syncSuccess);
      onDone();
      return true;
    }
    toast.error(syncErrorMessage(result.error.code));
    // Refresh on errors too so server-updated status (e.g. needs_reauth) or cooldown shows immediately.
    onDone();
    return false;
  } catch {
    toast.error(es.accounts.toasts.syncErrors.INTERNAL);
    return false;
  }
}

/** Calls `disconnectAccountAction` and shows the localized toast. */
export async function handleDisconnectAccount(
  accountId: string,
  onDone: () => void,
): Promise<boolean> {
  try {
    const result = await disconnectAccountAction({ accountId });
    if (result.ok) {
      toast.success(es.accounts.toasts.disconnected);
      onDone();
      return true;
    }
    toast.error(es.accounts.toasts.disconnectError);
    return false;
  } catch {
    toast.error(es.accounts.toasts.disconnectError);
    return false;
  }
}
