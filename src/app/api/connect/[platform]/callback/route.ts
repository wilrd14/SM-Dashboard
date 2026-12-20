import { connection, NextResponse, type NextRequest } from 'next/server';

import { accountsUrl, completeConnect } from '@/modules/accounts/connect-service';
import { OAUTH_STATE_COOKIE, oauthStateCookieOptions } from '@/modules/accounts/oauth-state';
import { requireUser } from '@/modules/auth/session';
import { getEnv } from '@/shared/config/env';
import { httpStatusFor } from '@/shared/lib/errors';

type RouteParams = { params: Promise<{ platform: string }> };

/**
 * Where the network sends the user back. Validates `state`, exchanges the code and redirects
 * to `/accounts?connected=<id>` or `/accounts?error=<code>`. The state cookie is single use.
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

  const outcome = await completeConnect({
    userId: session.data.user.id,
    platform,
    query: Object.fromEntries(request.nextUrl.searchParams),
    cookieValue: request.cookies.get(OAUTH_STATE_COOKIE)?.value,
  });
  const target = outcome.ok
    ? accountsUrl({ connected: outcome.data.accountId })
    : accountsUrl({ error: outcome.error });

  const response = NextResponse.redirect(target, 302);
  response.cookies.set(OAUTH_STATE_COOKIE, '', {
    ...oauthStateCookieOptions(getEnv().APP_URL),
    maxAge: 0,
  });
  return response;
}
