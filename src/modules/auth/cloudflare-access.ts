import { createPublicKey, verify, type JsonWebKey } from 'node:crypto';

import { z } from 'zod';

import { appError } from '@/shared/lib/errors';
import { err, ok, type Result } from '@/shared/lib/result';

/** Header that Cloudflare Access adds to every request it lets through. */
export const ACCESS_JWT_HEADER = 'cf-access-jwt-assertion';

// Allows small clock differences between Cloudflare and this server.
const CLOCK_LEEWAY_SECONDS = 60;
const CERTS_TTL_MS = 10 * 60 * 1000;

const jwkSchema = z.object({
  kid: z.string(),
  kty: z.literal('RSA'),
  n: z.string(),
  e: z.string(),
});
const certsSchema = z.object({ keys: z.array(jwkSchema) });
const headerSchema = z.object({ alg: z.literal('RS256'), kid: z.string() });
const claimsSchema = z.object({
  aud: z.union([z.string(), z.array(z.string())]),
  iss: z.string(),
  exp: z.number(),
  nbf: z.number().optional(),
  email: z.string().email(),
});

export type AccessJwk = z.infer<typeof jwkSchema>;
export type AccessClaims = { email: string; audience: string[]; issuer: string };
export type FetchCerts = (certsUrl: string) => Promise<AccessJwk[]>;

export type VerifyOptions = {
  teamDomain: string;
  audience: string;
  nowSeconds?: number;
  fetchCerts?: FetchCerts;
};

/** Normalises the team domain to `https://<team>.cloudflareaccess.com` without a trailing slash. */
export function normalizeTeamDomain(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, '');
  return trimmed.startsWith('https://') ? trimmed : `https://${trimmed}`;
}

/**
 * Downloads the public keys of the Access team.
 * Docs: https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/
 */
async function fetchAccessCerts(certsUrl: string): Promise<AccessJwk[]> {
  const response = await fetch(certsUrl, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Access certs request failed with status ${response.status}`);
  }
  return certsSchema.parse(await response.json()).keys;
}

const certsCache = new Map<string, { keys: AccessJwk[]; fetchedAt: number }>();

async function findKey(
  certsUrl: string,
  kid: string,
  fetchCerts: FetchCerts,
): Promise<AccessJwk | undefined> {
  const cached = certsCache.get(certsUrl);
  const fresh = cached && Date.now() - cached.fetchedAt < CERTS_TTL_MS;
  const hit = fresh ? cached.keys.find((key) => key.kid === kid) : undefined;
  if (hit) return hit;
  // Unknown kid or stale cache: Cloudflare rotates keys, so fetch the current set once.
  const keys = await fetchCerts(certsUrl);
  certsCache.set(certsUrl, { keys, fetchedAt: Date.now() });
  return keys.find((key) => key.kid === kid);
}

/** Clears cached keys; only tests need this. */
export function clearAccessCertsCache(): void {
  certsCache.clear();
}

function decodeJson(segment: string): unknown {
  try {
    return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
  } catch {
    // Not JSON: the caller rejects the token with a typed UNAUTHORIZED error.
    return undefined;
  }
}

function deny(message: string): Result<AccessClaims> {
  return err(appError('UNAUTHORIZED', message));
}

function checkClaims(payload: unknown, options: VerifyOptions, issuer: string) {
  const claims = claimsSchema.safeParse(payload);
  if (!claims.success) return deny('Malformed Access claims');
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const audience = Array.isArray(claims.data.aud) ? claims.data.aud : [claims.data.aud];
  if (!audience.includes(options.audience)) return deny('Access token audience mismatch');
  if (claims.data.iss !== issuer) return deny('Access token issuer mismatch');
  if (claims.data.exp + CLOCK_LEEWAY_SECONDS < now) return deny('Access token expired');
  if ((claims.data.nbf ?? 0) - CLOCK_LEEWAY_SECONDS > now)
    return deny('Access token not yet valid');
  return ok({ email: claims.data.email.toLowerCase(), audience, issuer });
}

/**
 * Verifies a Cloudflare Access JWT: RS256 signature against the team's public keys,
 * audience (application AUD tag), issuer (team domain) and expiry.
 */
export async function verifyAccessJwt(
  token: string,
  options: VerifyOptions,
): Promise<Result<AccessClaims>> {
  const [rawHeader, rawPayload, rawSignature, ...rest] = token.split('.');
  if (!rawHeader || !rawPayload || !rawSignature || rest.length > 0) {
    return deny('Malformed Access token');
  }
  const header = headerSchema.safeParse(decodeJson(rawHeader));
  if (!header.success) return deny('Unsupported Access token header');

  const issuer = normalizeTeamDomain(options.teamDomain);
  const jwk = await findKey(
    `${issuer}/cdn-cgi/access/certs`,
    header.data.kid,
    options.fetchCerts ?? fetchAccessCerts,
  );
  if (!jwk) return deny('Unknown Access signing key');

  const publicKey = createPublicKey({ key: jwk as JsonWebKey, format: 'jwk' });
  const signed = Buffer.from(`${rawHeader}.${rawPayload}`);
  const signature = Buffer.from(rawSignature, 'base64url');
  if (!verify('RSA-SHA256', signed, publicKey, signature)) {
    return deny('Invalid Access token signature');
  }
  return checkClaims(decodeJson(rawPayload), options, issuer);
}
