import { NextResponse, type NextRequest } from 'next/server';

import { checkAccessRequest } from '@/modules/auth/access-gate';
import { resolveAuthConfig, type AuthConfig } from '@/modules/auth/config';
import { getEnv } from '@/shared/config/env';
import { es } from '@/shared/lib/i18n/es';
import { errorReason, logger } from '@/shared/lib/logger';

function textResponse(body: string, status: number): NextResponse {
  return new NextResponse(body, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
}

/**
 * Lets a request through only when it carries a valid Cloudflare Access token for the owner.
 * `requireUser()` checks again on the server, so this is not the only barrier.
 */
export async function proxy(request: NextRequest) {
  let authConfig: AuthConfig;
  try {
    authConfig = resolveAuthConfig(getEnv());
  } catch (error) {
    logger.error('Auth configuration is invalid', { reason: (error as Error).message });
    return textResponse(es.auth.misconfigured, 500);
  }

  try {
    const access = await checkAccessRequest(request.headers, authConfig);
    if (!access.ok) {
      logger.warn('Request rejected by the Access check', { reason: access.error.message });
      return textResponse(es.auth.unauthorized, 401);
    }
  } catch (error) {
    logger.error('Access check failed', { reason: errorReason(error) });
    return textResponse(es.auth.unauthorized, 401);
  }
  return NextResponse.next();
}

export const config = {
  // Everything except static assets and the cron endpoint, which has its own CRON_SECRET check.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api/cron/).*)'],
};
