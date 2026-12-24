'use server';

import { cookies } from 'next/headers';

import { requireUser } from '@/modules/auth/session';
import type { Result } from '@/shared/lib/result';
import { THEME_COOKIE } from '@/shared/ui/theme';

import { updatePreferences } from './service';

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
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  return result;
}
