'use server';

import { requireUser } from '@/modules/auth/session';
import { appError } from '@/shared/lib/errors';
import { err, ok, type Result } from '@/shared/lib/result';

import { markAllRead } from './service';

export async function markAllReadAction(): Promise<Result<{ updated: number }>> {
  const session = await requireUser({ mode: 'action' });
  if (!session.ok) {
    return session;
  }
  try {
    const updated = await markAllRead(session.data.user.id);
    return ok({ updated });
  } catch {
    return err(appError('INTERNAL', 'No se pudieron marcar las notificaciones'));
  }
}
