import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { appError } from '@/shared/lib/errors';
import { err, ok, type Result } from '@/shared/lib/result';

import { auth, type AuthSession } from './auth';

export async function getSession(): Promise<AuthSession | null> {
  return auth.api.getSession({ headers: await headers() });
}

function loginPath(next?: string): string {
  if (!next || !next.startsWith('/') || next.startsWith('//')) {
    return '/login';
  }
  return `/login?next=${encodeURIComponent(next)}`;
}

/**
 * Requires a signed-in user.
 * Pages redirect to `/login?next=`. Server actions get `UNAUTHORIZED`.
 */
export async function requireUser(options?: {
  mode?: 'page' | 'action';
  next?: string;
}): Promise<Result<AuthSession>> {
  const session = await getSession();
  if (session) {
    return ok(session);
  }
  if (options?.mode === 'action') {
    return err(appError('UNAUTHORIZED', 'Authentication required'));
  }
  redirect(loginPath(options?.next));
}
