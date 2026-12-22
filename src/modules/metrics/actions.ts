'use server';

import { revalidatePath } from 'next/cache';

import { requireUser } from '@/modules/auth/session';
import { appError } from '@/shared/lib/errors';
import { errorReason, logger } from '@/shared/lib/logger';
import { err, type Result } from '@/shared/lib/result';

import { syncAccountNowSchema } from './schemas';
import { requestManualSync } from './sync-service';

/** "Sincronizar ahora" (RF-04): once every 5 minutes per account, otherwise `RATE_LIMITED`. */
export async function syncAccountNow(input: unknown): Promise<Result<{ runId: string }>> {
  const session = await requireUser({ mode: 'action' });
  if (!session.ok) {
    return session;
  }
  const parsed = syncAccountNowSchema.safeParse(input);
  if (!parsed.success) {
    return err(appError('VALIDATION', 'Invalid account id'));
  }
  try {
    const result = await requestManualSync(session.data.user.id, parsed.data.accountId);
    if (result.ok) {
      revalidatePath('/', 'layout');
    }
    return result;
  } catch (error) {
    logger.error('Manual sync failed', {
      userId: session.data.user.id,
      accountId: parsed.data.accountId,
      reason: errorReason(error),
    });
    return err(appError('INTERNAL', 'Manual sync failed'));
  }
}
