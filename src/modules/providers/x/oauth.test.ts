import { describe, expect, it, vi } from 'vitest';

import errors from './__fixtures__/errors.json';
import { exchangeCodeForTokens, getAuthorizationUrl, isConfigured, refreshTokens } from './oauth';
import { calls, callsTo, env, failure, reply, setupFakeX, token, TOKENS } from './test-helpers';

vi.mock('@/shared/config/env', async () => {
  const { env } = await import('./test-helpers');
  return { getEnv: () => env.current };
});

const REDIRECT_URI = 'http://localhost:3000/api/connect/x/callback';
// Example pair of https://www.rfc-editor.org/rfc/rfc7636#appendix-B
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const BASIC = `Basic ${Buffer.from('fixture-id:fixture-secret').toString('base64')}`;

function exchange() {
  return exchangeCodeForTokens({
    code: 'fixture-code',
    redirectUri: REDIRECT_URI,
    codeVerifier: VERIFIER,
  });
}

function sentBody() {
  return Object.fromEntries(callsTo('token')[0]?.init.body as URLSearchParams);
}

setupFakeX();

describe('configuration', () => {
  it('needs both credentials', async () => {
    expect(isConfigured()).toBe(true);
    for (const current of [{}, { X_CLIENT_ID: 'fixture-id' }, { X_CLIENT_SECRET: 'secret' }]) {
      env.current = current;
      expect(isConfigured()).toBe(false);
    }
    expect(await failure(refreshTokens(TOKENS))).toMatchObject({
      kind: 'permanent',
      message: 'X is not configured',
    });
    expect(calls).toHaveLength(0);
  });
});

describe('authorization', () => {
  it('asks for the read scopes with PKCE S256', () => {
    const url = new URL(
      getAuthorizationUrl({
        state: 'fixture-state',
        redirectUri: REDIRECT_URI,
        codeVerifier: VERIFIER,
      }),
    );
    expect(url.origin + url.pathname).toBe('https://x.com/i/oauth2/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'fixture-id',
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      scope: 'tweet.read users.read offline.access',
      state: 'fixture-state',
      code_challenge: CHALLENGE,
      code_challenge_method: 'S256',
    });
  });

  it('exchanges the code with the Basic header and no client_id in the body', async () => {
    expect(await exchange()).toEqual({
      accessToken: 'fixture-access',
      refreshToken: 'fixture-refresh',
      expiresAt: new Date('2026-03-20T14:00:00Z'),
      scopes: ['users.read', 'tweet.read', 'offline.access'],
    });
    const [request] = callsTo('token');
    expect(request?.init.method).toBe('POST');
    expect(request?.init.headers).toEqual({ authorization: BASIC });
    expect(sentBody()).toEqual({
      grant_type: 'authorization_code',
      code: 'fixture-code',
      code_verifier: VERIFIER,
      redirect_uri: REDIRECT_URI,
    });
  });

  it.each([
    [
      'a read scope is missing',
      { scope: 'users.read offline.access' },
      'X permissions not granted: tweet.read',
    ],
    [
      'no scope is granted',
      { scope: undefined },
      'X permissions not granted: tweet.read, users.read',
    ],
    ['there is no refresh token', { refresh_token: undefined }, 'X did not return a refresh token'],
  ])('fails when %s', async (_name, change, message) => {
    reply('token', { body: { ...token, ...change } });
    expect(await failure(exchange())).toMatchObject({ kind: 'auth', message });
  });
});

describe('refresh', () => {
  it('stores the new refresh token', async () => {
    reply('token', {
      body: { ...token, access_token: 'fixture-access-2', refresh_token: 'fixture-refresh-2' },
    });
    expect(await refreshTokens(TOKENS)).toMatchObject({
      accessToken: 'fixture-access-2',
      refreshToken: 'fixture-refresh-2',
      expiresAt: new Date('2026-03-20T14:00:00Z'),
    });
    expect(callsTo('token')[0]?.init.headers).toEqual({ authorization: BASIC });
    expect(sentBody()).toEqual({ grant_type: 'refresh_token', refresh_token: 'fixture-refresh' });
  });

  it('keeps the previous refresh token and scopes when X sends none', async () => {
    reply('token', { body: { access_token: 'fixture-access-2', expires_in: 7200 } });
    expect(await refreshTokens(TOKENS)).toMatchObject({
      accessToken: 'fixture-access-2',
      refreshToken: 'fixture-refresh',
      scopes: TOKENS.scopes,
    });
  });

  it('asks to reconnect without a refresh token', async () => {
    const tokens = { accessToken: 'fixture-access', scopes: [] };
    expect(await failure(refreshTokens(tokens))).toMatchObject({ kind: 'auth' });
    expect(calls).toHaveLength(0);
  });
});

describe('token endpoint errors', () => {
  it.each([
    ['invalidGrant', 400, 'auth', 'HTTP 400 error:invalid_grant'],
    ['invalidRequest', 400, 'auth', 'HTTP 400 error:invalid_request'],
    ['invalidClient', 401, 'permanent', 'HTTP 401 error:invalid_client'],
    ['unauthorizedClient', 400, 'permanent', 'HTTP 400 error:unauthorized_client'],
    ['unauthorized', 401, 'permanent', 'HTTP 401 status:401'],
    [
      'clientForbidden',
      403,
      'permanent',
      'HTTP 403 type:https://api.x.com/2/problems/client-forbidden',
    ],
  ] as const)('maps %s (HTTP %i) of a refresh to %s', async (name, status, kind, message) => {
    reply('token', { status, body: errors[name] });
    const error = await failure(refreshTokens(TOKENS));
    expect(error).toMatchObject({ kind, status, message });
    expect(error.cause).toBeUndefined();
  });

  it.each([
    ['invalidGrant', 'auth'],
    ['invalidRequest', 'permanent'],
  ] as const)('maps %s of a code exchange to %s', async (name, kind) => {
    reply('token', { status: 400, body: errors[name] });
    expect(await failure(exchange())).toMatchObject({ kind, status: 400 });
  });

  it.each([
    [503, 'temporary'],
    [429, 'rate_limited'],
  ])('does not ask to reconnect for an HTTP %i with invalid_request', async (status, kind) => {
    // The wait is over 10 s, so it fails without retrying.
    reply('token', { status, body: errors.invalidRequest, headers: { 'retry-after': '600' } });
    expect(await failure(refreshTokens(TOKENS))).toMatchObject({ kind, status });
  });

  it('keeps the wait of a 429', async () => {
    const headers = { 'retry-after': '600' };
    reply('token', { status: 429, body: errors.tooManyRequests, headers });
    expect(await failure(refreshTokens(TOKENS))).toMatchObject({
      kind: 'rate_limited',
      retryAfterSeconds: 600,
    });
  });

  it.each([
    ['is not JSON', '<html>fixture-access</html>', 'temporary'],
    ['has no access token', { ...token, access_token: undefined }, 'permanent'],
  ])('rejects an answer that %s without quoting it', async (_name, body, kind) => {
    reply('token', { body });
    const error = await failure(refreshTokens(TOKENS));
    expect(error).toMatchObject({ kind, message: 'Unexpected response from X' });
    expect(error.cause).toBeUndefined();
  });
});
