import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createTestSigner,
  signAccessToken,
  TEST_AUDIENCE,
  TEST_TEAM_DOMAIN,
} from './__fixtures__/access-token';
import { clearAccessCertsCache, normalizeTeamDomain, verifyAccessJwt } from './cloudflare-access';

const signer = createTestSigner();
const options = {
  teamDomain: TEST_TEAM_DOMAIN,
  audience: TEST_AUDIENCE,
  fetchCerts: signer.fetchCerts,
};

beforeEach(() => {
  clearAccessCertsCache();
});

describe('verifyAccessJwt', () => {
  it('accepts a valid token and returns the lower-cased email', async () => {
    const token = signAccessToken(signer.privateKey, { email: 'Owner@Example.com' });

    const result = await verifyAccessJwt(token, options);

    expect(result).toEqual({
      ok: true,
      data: { email: 'owner@example.com', audience: [TEST_AUDIENCE], issuer: TEST_TEAM_DOMAIN },
    });
  });

  it('accepts a string audience and a team domain written without https', async () => {
    const token = signAccessToken(signer.privateKey, { aud: TEST_AUDIENCE });
    const result = await verifyAccessJwt(token, {
      ...options,
      teamDomain: 'sm-test.cloudflareaccess.com/',
    });
    expect(result.ok).toBe(true);
  });

  it.each([
    ['another audience', { aud: ['other-aud'] }, 'Access token audience mismatch'],
    [
      'another issuer',
      { iss: 'https://evil.cloudflareaccess.com' },
      'Access token issuer mismatch',
    ],
    ['an expired token', { exp: Math.floor(Date.now() / 1000) - 120 }, 'Access token expired'],
    ['a future token', { nbf: Math.floor(Date.now() / 1000) + 600 }, 'Access token not yet valid'],
    ['no email', { email: undefined }, 'Malformed Access claims'],
  ])('rejects %s', async (_case, claims, message) => {
    const token = signAccessToken(signer.privateKey, claims);
    const result = await verifyAccessJwt(token, options);
    expect(result).toEqual({ ok: false, error: { code: 'UNAUTHORIZED', message } });
  });

  it('rejects a token signed by another key with the same kid', async () => {
    const intruder = createTestSigner();
    const token = signAccessToken(intruder.privateKey);
    const result = await verifyAccessJwt(token, options);
    expect(result.ok ? '' : result.error.message).toBe('Invalid Access token signature');
  });

  it('rejects a tampered payload', async () => {
    const [header, , signature] = signAccessToken(signer.privateKey).split('.');
    const forged = Buffer.from(JSON.stringify({ email: 'someone@example.com' })).toString(
      'base64url',
    );
    const result = await verifyAccessJwt(`${header}.${forged}.${signature}`, options);
    expect(result.ok).toBe(false);
  });

  it('rejects alg none and other algorithms', async () => {
    const token = signAccessToken(signer.privateKey, {}, { alg: 'none' });
    const result = await verifyAccessJwt(token, options);
    expect(result.ok ? '' : result.error.message).toBe('Unsupported Access token header');
  });

  it('rejects malformed tokens', async () => {
    for (const token of ['', 'abc', 'a.b', 'a.b.c.d', '!!.!!.!!']) {
      const result = await verifyAccessJwt(token, options);
      expect(result.ok).toBe(false);
    }
  });

  it('refetches the keys once when the kid is unknown', async () => {
    const fetchCerts = vi.fn(signer.fetchCerts);
    const token = signAccessToken(signer.privateKey, {}, { kid: 'rotated-kid' });
    const result = await verifyAccessJwt(token, { ...options, fetchCerts });
    expect(result.ok ? '' : result.error.message).toBe('Unknown Access signing key');
    expect(fetchCerts).toHaveBeenCalledWith(`${TEST_TEAM_DOMAIN}/cdn-cgi/access/certs`);
  });

  it('reuses cached keys for later tokens', async () => {
    const fetchCerts = vi.fn(signer.fetchCerts);
    await verifyAccessJwt(signAccessToken(signer.privateKey), { ...options, fetchCerts });
    await verifyAccessJwt(signAccessToken(signer.privateKey), { ...options, fetchCerts });
    expect(fetchCerts).toHaveBeenCalledTimes(1);
  });
});

describe('normalizeTeamDomain', () => {
  it('adds https and drops trailing slashes', () => {
    expect(normalizeTeamDomain('team.cloudflareaccess.com//')).toBe(
      'https://team.cloudflareaccess.com',
    );
  });
});
