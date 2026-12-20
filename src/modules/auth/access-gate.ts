import { appError } from '@/shared/lib/errors';
import { err, ok, type Result } from '@/shared/lib/result';

import { ACCESS_JWT_HEADER, verifyAccessJwt, type FetchCerts } from './cloudflare-access';
import type { AuthConfig } from './config';

/**
 * Decides whether a request comes from the owner, without touching the database, so both the
 * proxy and `getSession()` use the same rule. Local mode always lets the owner through.
 */
export async function checkAccessRequest(
  requestHeaders: Headers,
  config: AuthConfig,
  fetchCerts?: FetchCerts,
): Promise<Result<{ email: string }>> {
  if (config.mode === 'local') {
    return ok({ email: config.ownerEmail });
  }

  const token = requestHeaders.get(ACCESS_JWT_HEADER);
  if (!token) {
    return err(appError('UNAUTHORIZED', 'Missing Access token'));
  }
  const verified = await verifyAccessJwt(token, {
    teamDomain: config.teamDomain,
    audience: config.audience,
    fetchCerts,
  });
  if (!verified.ok) {
    return verified;
  }
  if (verified.data.email !== config.ownerEmail) {
    return err(appError('UNAUTHORIZED', 'Access email is not the owner'));
  }
  return ok({ email: verified.data.email });
}
