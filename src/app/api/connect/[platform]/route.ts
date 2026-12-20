import { connection, NextResponse, type NextRequest } from 'next/server';

import { accountsUrl, startConnect } from '@/modules/accounts/connect-service';
import { OAUTH_STATE_COOKIE, oauthStateCookieOptions } from '@/modules/accounts/oauth-state';
import { connectQuerySchema } from '@/modules/accounts/schemas';
import { requireUser } from '@/modules/auth/session';
import { getEnv } from '@/shared/config/env';
import { httpStatusFor } from '@/shared/lib/errors';

type RouteParams = { params: Promise<{ platform: string }> };

/**
 * Starts connecting (or, with `?accountId=`, reconnecting) a social account: stores `state`
 * and the PKCE verifier in the `oauth_state` cookie and redirects to the network.
 */
export async function GET(request: NextRequest, { params }: RouteParams) {
  await connection();
  const session = await requireUser({ mode: 'action' });
  if (!session.ok) {
    return NextResponse.json(
      { error: session.error },
      { status: httpStatusFor(session.error.code) },
    );
  }
  const { platform } = await params;
  const query = connectQuerySchema.safeParse({
    accountId: request.nextUrl.searchParams.get('accountId') ?? undefined,
  });
  if (!query.success) {
    return NextResponse.redirect(accountsUrl({ error: 'not_found' }), 302);
  }

  const started = await startConnect({
    userId: session.data.user.id,
    platform,
    accountId: query.data.accountId,
  });
  if (!started.ok) {
    return NextResponse.redirect(accountsUrl({ error: started.error }), 302);
  }
  const response = NextResponse.redirect(started.data.authorizationUrl, 302);
  response.cookies.set(
    OAUTH_STATE_COOKIE,
    started.data.cookieValue,
    oauthStateCookieOptions(getEnv().APP_URL),
  );
  return response;
}
