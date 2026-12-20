'use server';

import { cookies, headers } from 'next/headers';

import { auth } from '@/modules/auth/auth';
import { requireUser } from '@/modules/auth/session';
import { appError } from '@/shared/lib/errors';
import { err, type Result } from '@/shared/lib/result';
import { THEME_COOKIE } from '@/shared/ui/theme';

import { deleteAccount, updatePreferences } from './service';

export async function updatePreferencesAction(
  input: unknown,
): Promise<Result<{ timezone: string; theme: string }>> {
  const session = await requireUser({ mode: 'action' });
  if (!session.ok) {
    return session;
  }

  const result = await updatePreferences(session.data.user.id, input);
  if (result.ok && typeof input === 'object' && input !== null && 'theme' in input) {
    const store = await cookies();
    store.set(THEME_COOKIE, result.data.theme, {
      httpOnly: false,
      sameSite: 'lax',
      path: '/',
    });
  }
  return result;
}

export async function deleteUserAction(input: unknown): Promise<Result<{ deleted: true }>> {
  const session = await requireUser({ mode: 'action' });
  if (!session.ok) {
    return session;
  }
  const confirmEmail =
    typeof input === 'object' && input !== null && 'confirmEmail' in input
      ? String((input as { confirmEmail: unknown }).confirmEmail ?? '')
      : '';
  if (!confirmEmail) {
    return err(appError('VALIDATION', 'El email de confirmación es obligatorio'));
  }
  const result = await deleteAccount(session.data.user.id, confirmEmail);
  if (result.ok) {
    // Sessions already cascade with the user row; signing out also clears the session cookie.
    await auth.api.signOut({ headers: await headers() });
  }
  return result;
}
