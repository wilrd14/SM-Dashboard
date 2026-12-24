'use server';

import { revalidatePath } from 'next/cache';

import { requireUser } from '@/modules/auth/session';
import { appError } from '@/shared/lib/errors';
import { errorReason, logger } from '@/shared/lib/logger';
import { err, type Result } from '@/shared/lib/result';

import { disconnectAccountSchema } from './schemas';
import { disconnectAccount } from './service';

/** Disconnects one of the owner's accounts (RF-03). Another user's account → `NOT_FOUND`. */
export async function disconnectAccountAction(input: unknown): Promise<Result<void>> {
  const session = await requireUser({ mode: 'action' });
  if (!session.ok) {
    return session;
  }
  const parsed = disconnectAccountSchema.safeParse(input);
  if (!parsed.success) {
    return err(appError('VALIDATION', 'Invalid account id'));
  }
  try {
    const result = await disconnectAccount(session.data.user.id, parsed.data.accountId);
    if (result.ok) {
      revalidatePath('/accounts');
    }
    return result;
  } catch (error) {
    logger.error('Disconnect failed', {
      userId: session.data.user.id,
      accountId: parsed.data.accountId,
      reason: errorReason(error),
    });
    return err(appError('INTERNAL', 'Disconnect failed'));
  }
}
