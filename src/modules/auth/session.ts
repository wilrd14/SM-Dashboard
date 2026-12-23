import { io } from 'next/cache';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';

import { getEnv } from '@/shared/config/env';
import { appError } from '@/shared/lib/errors';
import { logger } from '@/shared/lib/logger';
import { err, ok, type Result } from '@/shared/lib/result';

import { checkAccessRequest } from './access-gate';
import type { FetchCerts } from './cloudflare-access';
import { resolveAuthConfig, type AuthConfig } from './config';
import { ensureOwnerUser, type OwnerUser } from './repository';

export type AuthSession = { user: OwnerUser };

/** Resolves the owner from the request, or null when it did not come through Access as the owner. */
export async function resolveSession(
  requestHeaders: Headers,
  config: AuthConfig,
  fetchCerts?: FetchCerts,
): Promise<AuthSession | null> {
  const access = await checkAccessRequest(requestHeaders, config, fetchCerts);
  if (!access.ok) {
    logger.warn('Request rejected by the Access check', { reason: access.error.message });
    return null;
  }
  return { user: await ensureOwnerUser(access.data.email) };
}

/** Returns the signed-in owner, or null when the request did not pass Cloudflare Access. */
export async function getSession(): Promise<AuthSession | null> {
  const requestHeaders = await headers();
  const config = resolveAuthConfig(getEnv());
  // `headers()` also resolves in runtime prerenders, where the token check may not read the clock:
  // https://nextjs.org/docs/app/api-reference/functions/io#synchronous-io-after-request-data
  if (config.mode === 'cloudflare-access') await io();
  return resolveSession(requestHeaders, config);
}

/**
 * Requires the owner. Server actions get `UNAUTHORIZED`. Pages answer 404: behind Access a page
 * request without a valid token never got through Cloudflare, so it learns nothing.
 */
export async function requireUser(options?: {
  mode?: 'page' | 'action';
}): Promise<Result<AuthSession>> {
  const session = await getSession();
  if (session) {
    return ok(session);
  }
  if (options?.mode === 'action') {
    return err(appError('UNAUTHORIZED', 'Authentication required'));
  }
  notFound();
}
