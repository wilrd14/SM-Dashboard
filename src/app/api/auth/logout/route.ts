import { connection, NextResponse, type NextRequest } from 'next/server';

import { resolveAuthConfig } from '@/modules/auth/config';
import { getEnv } from '@/shared/config/env';

/**
 * "Cerrar sesión" ends the Cloudflare Access session on this domain. Local mode has no
 * session to end, so it goes back to the dashboard.
 * Docs: https://developers.cloudflare.com/cloudflare-one/identity/users/session-management/
 */
export async function GET(request: NextRequest) {
  // Read the auth mode per request, never at build time.
  await connection();
  const target =
    resolveAuthConfig(getEnv()).mode === 'local' ? '/dashboard' : '/cdn-cgi/access/logout';
  return NextResponse.redirect(new URL(target, request.url));
}
