import { beforeAll, describe, expect, it } from 'vitest';

import { decryptSecret, encryptSecret } from '@/shared/lib/crypto';

import {
  createOAuthState,
  OAUTH_STATE_TTL_SECONDS,
  oauthStateCookieOptions,
  randomToken,
  sealOAuthState,
  verifyOAuthState,
} from './oauth-state';

beforeAll(() => {
  process.env.DATABASE_URL ??= 'postgresql://sm_dashboard:sm_dashboard@localhost:5432/sm_dashboard';
  process.env.APP_URL ??= 'http://localhost:3000';
  process.env.TOKEN_ENCRYPTION_KEY ??= 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
  process.env.CRON_SECRET ??= 'replace-with-a-long-random-string';
});

const now = new Date('2026-12-20T12:00:00Z');

function sealed(accountId?: string) {
  const payload = createOAuthState({ platform: 'mock', userId: 'user-1', accountId, now });
  return { payload, cookieValue: sealOAuthState(payload) };
}

describe('oauth state cookie', () => {
  it('creates 32-byte random values for state and the PKCE verifier', () => {
    const token = randomToken();
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(randomToken()).not.toBe(token);
    const { payload } = sealed();
    expect(payload.state).not.toBe(payload.codeVerifier);
    expect(payload.exp).toBe(now.getTime() + OAUTH_STATE_TTL_SECONDS * 1000);
  });

  it('accepts the cookie for the same state, platform and user and keeps accountId', () => {
    const { payload, cookieValue } = sealed('8a1f2f4e-1d3c-4b5a-9e6f-7a8b9c0d1e2f');
    const verified = verifyOAuthState({
      cookieValue,
      state: payload.state,
      platform: 'mock',
      userId: 'user-1',
      now,
    });
    expect(verified).toEqual(payload);
    expect(cookieValue).not.toContain(payload.codeVerifier);
  });

  it.each([
    ['a different state', { state: 'other' }],
    ['a missing state', { state: undefined }],
    ['a missing cookie', { cookieValue: undefined }],
    ['another platform', { platform: 'x' as const }],
    ['another user', { userId: 'user-2' }],
    ['an expired cookie', { now: new Date(now.getTime() + OAUTH_STATE_TTL_SECONDS * 1000) }],
    ['a tampered cookie', { cookieValue: 'v1:AAAA:BBBB:CCCC' }],
  ])('rejects %s', (_label, override) => {
    const { payload, cookieValue } = sealed();
    const input = {
      cookieValue,
      state: payload.state,
      platform: 'mock' as const,
      userId: 'user-1',
      now,
      ...override,
    };
    expect(verifyOAuthState(input)).toBeUndefined();
  });

  it('seals with a key derived from TOKEN_ENCRYPTION_KEY, not with the key itself', () => {
    const { payload, cookieValue } = sealed();
    expect(cookieValue).toMatch(/^v1\.[\w-]+\.[\w-]+\.[\w-]+$/);
    expect(() => decryptSecret(cookieValue.replaceAll('.', ':'))).toThrow();

    const withMasterKey = encryptSecret(JSON.stringify(payload));
    const input = { state: payload.state, platform: 'mock' as const, userId: 'user-1', now };
    expect(verifyOAuthState({ ...input, cookieValue: withMasterKey })).toBeUndefined();
    expect(
      verifyOAuthState({ ...input, cookieValue: withMasterKey.replaceAll(':', '.') }),
    ).toBeUndefined();
  });

  it('rejects a sealed cookie with any byte changed', () => {
    const { payload, cookieValue } = sealed();
    const parts = cookieValue.split('.');
    const input = { state: payload.state, platform: 'mock' as const, userId: 'user-1', now };
    expect(verifyOAuthState({ ...input, cookieValue })).toEqual(payload);

    for (const index of [1, 2, 3]) {
      const bytes = Buffer.from(parts[index] ?? '', 'base64url');
      bytes[0] = (bytes[0] ?? 0) ^ 0x01;
      const tamperedParts = [...parts];
      tamperedParts[index] = bytes.toString('base64url');
      expect(verifyOAuthState({ ...input, cookieValue: tamperedParts.join('.') })).toBeUndefined();
    }
  });

  it('uses a short-lived httpOnly Lax cookie, secure only over https', () => {
    expect(oauthStateCookieOptions('http://localhost:3000')).toEqual({
      httpOnly: true,
      sameSite: 'lax',
      secure: false,
      path: '/api/connect',
      maxAge: 600,
    });
    expect(oauthStateCookieOptions('https://sm.example.com').secure).toBe(true);
  });
});
