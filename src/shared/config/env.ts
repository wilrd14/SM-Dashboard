import { z } from 'zod';

const optionalString = z
  .string()
  .optional()
  .transform((value) => (value === '' ? undefined : value));

const requiredString = z.string().min(1);

function isBase64Key32Bytes(value: string): boolean {
  try {
    return Buffer.from(value, 'base64').length === 32;
  } catch {
    return false;
  }
}

/** Environment variables from SYSTEM-ARCHITECTURE.md §13. Social network credentials are optional. */
export const envSchema = z.object({
  DATABASE_URL: requiredString,
  DATABASE_URL_TEST: optionalString,
  APP_URL: requiredString,
  // Unused since Cloudflare Access replaced Better Auth sessions; kept optional so old env files load.
  BETTER_AUTH_SECRET: optionalString,
  // `local` skips Cloudflare Access for development and tests; it is refused in production.
  AUTH_MODE: z.enum(['cloudflare-access', 'local']).optional(),
  CF_ACCESS_TEAM_DOMAIN: optionalString,
  CF_ACCESS_AUD: optionalString,
  OWNER_EMAIL: optionalString,
  TOKEN_ENCRYPTION_KEY: requiredString.refine(isBase64Key32Bytes, {
    message: 'must be 32 bytes encoded as base64',
  }),
  CRON_SECRET: requiredString,
  ENABLE_MOCK_PROVIDER: z.enum(['true', 'false']).optional(),
  META_APP_ID: optionalString,
  META_APP_SECRET: optionalString,
  X_CLIENT_ID: optionalString,
  X_CLIENT_SECRET: optionalString,
  LINKEDIN_CLIENT_ID: optionalString,
  LINKEDIN_CLIENT_SECRET: optionalString,
  TIKTOK_CLIENT_KEY: optionalString,
  TIKTOK_CLIENT_SECRET: optionalString,
  GOOGLE_CLIENT_ID: optionalString,
  GOOGLE_CLIENT_SECRET: optionalString,
});

export type Env = z.infer<typeof envSchema>;

function formatEnvError(error: z.ZodError): string {
  const details = error.issues
    .map((issue) => {
      const name = issue.path.join('.') || 'env';
      return `- ${name}: ${issue.message}`;
    })
    .join('\n');

  return `Invalid environment variables:\n${details}`;
}

/**
 * Validates environment variables and throws a readable error when a required value is missing.
 */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    throw new Error(formatEnvError(parsed.error));
  }
  return parsed.data;
}

let cachedEnv: Env | undefined;

/**
 * Returns the validated environment, loading it on first use.
 */
export function getEnv(): Env {
  cachedEnv ??= loadEnv();
  return cachedEnv;
}
