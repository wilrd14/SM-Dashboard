import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';

import type { AccessJwk, FetchCerts } from '../cloudflare-access';

export const TEST_TEAM_DOMAIN = 'https://sm-test.cloudflareaccess.com';
export const TEST_AUDIENCE = 'test-aud-tag';
export const TEST_KID = 'test-kid';

/** RSA key pair standing in for the Access team's signing key in tests. */
export function createTestSigner(kid = TEST_KID) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const exported = publicKey.export({ format: 'jwk' });
  const jwk: AccessJwk = { kid, kty: 'RSA', n: String(exported.n), e: String(exported.e) };
  const fetchCerts: FetchCerts = async () => [jwk];
  return { privateKey, jwk, fetchCerts, kid };
}

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

/** Builds a signed token shaped like the one Cloudflare Access sends. */
export function signAccessToken(
  privateKey: KeyObject,
  claims: Record<string, unknown> = {},
  header: Record<string, unknown> = {},
): string {
  const now = Math.floor(Date.now() / 1000);
  const body = encode({ alg: 'RS256', kid: TEST_KID, typ: 'JWT', ...header });
  const payload = encode({
    aud: [TEST_AUDIENCE],
    iss: TEST_TEAM_DOMAIN,
    email: 'owner@example.com',
    iat: now,
    nbf: now,
    exp: now + 3600,
    type: 'app',
    ...claims,
  });
  const signature = sign('RSA-SHA256', Buffer.from(`${body}.${payload}`), privateKey);
  return `${body}.${payload}.${signature.toString('base64url')}`;
}
