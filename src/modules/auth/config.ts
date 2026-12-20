import type { Env } from '@/shared/config/env';

/** Owner used in local mode when OWNER_EMAIL is empty: the demo user that `npm run db:seed` creates. */
export const LOCAL_OWNER_EMAIL = 'demo@sm-dashboard.local';

export type AuthConfig =
  | { mode: 'local'; ownerEmail: string }
  | { mode: 'cloudflare-access'; ownerEmail: string; teamDomain: string; audience: string };

/**
 * Reads how requests are authenticated. Cloudflare Access is the default; `local` is refused
 * in production so a forgotten variable can never open the app.
 */
export function resolveAuthConfig(
  env: Env,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): AuthConfig {
  const mode = env.AUTH_MODE ?? 'cloudflare-access';
  if (mode === 'local') {
    if (nodeEnv === 'production') {
      throw new Error('AUTH_MODE=local is not allowed in production');
    }
    return { mode, ownerEmail: (env.OWNER_EMAIL ?? LOCAL_OWNER_EMAIL).toLowerCase() };
  }

  const missing = (['CF_ACCESS_TEAM_DOMAIN', 'CF_ACCESS_AUD', 'OWNER_EMAIL'] as const).filter(
    (name) => !env[name],
  );
  if (!env.CF_ACCESS_TEAM_DOMAIN || !env.CF_ACCESS_AUD || !env.OWNER_EMAIL) {
    throw new Error(`Cloudflare Access is missing: ${missing.join(', ')}`);
  }
  return {
    mode,
    ownerEmail: env.OWNER_EMAIL.toLowerCase(),
    teamDomain: env.CF_ACCESS_TEAM_DOMAIN,
    audience: env.CF_ACCESS_AUD,
  };
}
