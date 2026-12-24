import { createHash } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import { tiktokProvider } from '.';
import errors from './__fixtures__/errors.json';
import {
  calls,
  callsTo,
  env,
  failure,
  OPEN_ID,
  reply,
  setupFakeTikTok,
  token,
  tokenRefresh,
  TOKENS,
} from './test-helpers';

vi.mock('@/shared/config/env', async () => {
  const { env } = await import('./test-helpers');
  return { getEnv: () => env.current };
});

const DESKTOP_REDIRECT_URI = 'http://localhost:3000/api/connect/tiktok/callback';
const WEB_REDIRECT_URI = 'https://dashboard.example.com/api/connect/tiktok/callback';
const VERIFIER = 'v'.repeat(43);
const ALL_SCOPES = 'user.info.basic,user.info.profile,user.info.stats,video.list';

function exchange(redirectUri = DESKTOP_REDIRECT_URI) {
  return tiktokProvider.exchangeCode({
    code: 'fixture-code',
    redirectUri,
    codeVerifier: VERIFIER,
  });
}

setupFakeTikTok();

describe('configuration', () => {
  it('needs both credentials', () => {
    expect(tiktokProvider.isConfigured()).toBe(true);
    env.current = { TIKTOK_CLIENT_KEY: 'fixture-key' };
    expect(tiktokProvider.isConfigured()).toBe(false);
    env.current = { TIKTOK_CLIENT_SECRET: 'fixture-secret' };
    expect(tiktokProvider.isConfigured()).toBe(false);
    env.current = {};
    expect(tiktokProvider.isConfigured()).toBe(false);
  });

  it('reports only the metrics TikTok Display API really gives', () => {
    expect(tiktokProvider.capabilities.metrics).toEqual({
      followers: true,
      impressions: false,
      reach: false,
      engagements: false,
      profileViews: false,
    });
  });
});

describe('OAuth', () => {
  it('sends hex-encoded S256 PKCE for localhost desktop redirects', () => {
    const url = new URL(
      tiktokProvider.getAuthorizationUrl({
        state: 'fixture-state',
        redirectUri: DESKTOP_REDIRECT_URI,
        codeVerifier: VERIFIER,
      }),
    );
    expect(url.origin + url.pathname).toBe('https://www.tiktok.com/v2/auth/authorize/');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_key: 'fixture-key',
      redirect_uri: DESKTOP_REDIRECT_URI,
      response_type: 'code',
      scope: ALL_SCOPES,
      state: 'fixture-state',
      code_challenge: createHash('sha256').update(VERIFIER).digest('hex'),
      code_challenge_method: 'S256',
    });
    expect(url.searchParams.get('code_challenge')).not.toBe(
      createHash('sha256').update(VERIFIER).digest('base64url'),
    );
  });

  it('omits PKCE for HTTPS web redirects per login-kit-web docs', () => {
    const url = new URL(
      tiktokProvider.getAuthorizationUrl({
        state: 'fixture-state',
        redirectUri: WEB_REDIRECT_URI,
        codeVerifier: VERIFIER,
      }),
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_key: 'fixture-key',
      redirect_uri: WEB_REDIRECT_URI,
      response_type: 'code',
      scope: ALL_SCOPES,
      state: 'fixture-state',
    });
  });

  it('exchanges the desktop code with code_verifier and reads the profile', async () => {
    const [result] = await exchange(DESKTOP_REDIRECT_URI);
    expect(result).toEqual({
      tokens: {
        accessToken: 'fixture-access',
        refreshToken: 'fixture-refresh',
        expiresAt: new Date('2026-03-21T12:00:00Z'),
        scopes: token.scope.split(','),
      },
      profile: {
        externalId: OPEN_ID,
        handle: 'canal_de_prueba',
        displayName: 'Canal de prueba',
        avatarUrl: 'https://example.com/avatar.jpg',
        profileUrl: 'https://www.tiktok.com/@canal_de_prueba',
      },
    });
    const [request] = callsTo('token');
    expect(request?.init.method).toBe('POST');
    expect(request?.init.headers).toEqual({
      'content-type': 'application/x-www-form-urlencoded',
    });
    expect(Object.fromEntries(request?.init.body as URLSearchParams)).toEqual({
      client_key: 'fixture-key',
      client_secret: 'fixture-secret',
      grant_type: 'authorization_code',
      code: 'fixture-code',
      redirect_uri: DESKTOP_REDIRECT_URI,
      code_verifier: VERIFIER,
    });
    expect(callsTo('user/info')[0]?.init.headers).toEqual({
      authorization: 'Bearer fixture-access',
    });
  });

  it('exchanges an HTTPS web code without code_verifier', async () => {
    await exchange(WEB_REDIRECT_URI);
    const body = Object.fromEntries(callsTo('token')[0]?.init.body as URLSearchParams);
    expect(body).toEqual({
      client_key: 'fixture-key',
      client_secret: 'fixture-secret',
      grant_type: 'authorization_code',
      code: 'fixture-code',
      redirect_uri: WEB_REDIRECT_URI,
    });
    expect(body.code_verifier).toBeUndefined();
  });

  it('falls back cleanly when optional profile fields are missing', async () => {
    reply('user/info', {
      body: {
        data: { user: { open_id: OPEN_ID, display_name: 'Solo Nombre' } },
        error: { code: 'ok', message: '' },
      },
    });
    const [account] = await exchange();
    expect(account?.profile).toEqual({
      externalId: OPEN_ID,
      handle: 'Solo Nombre',
      displayName: 'Solo Nombre',
      avatarUrl: undefined,
      profileUrl: 'https://www.tiktok.com',
    });
  });

  it('names missing permissions when the user skips a scope', async () => {
    reply('token', { body: { ...token, scope: 'user.info.basic,video.list' } });
    expect(await failure(exchange())).toMatchObject({
      kind: 'auth',
      message: 'TikTok permissions not granted: user.info.profile, user.info.stats',
    });
    expect(callsTo('user/info')).toHaveLength(0);
  });

  it('rejects a token exchange response without a refresh token', async () => {
    reply('token', { body: { ...token, refresh_token: undefined } });
    expect(await failure(exchange())).toMatchObject({
      kind: 'auth',
      message: 'TikTok did not return a refresh token',
    });
  });

  it('refreshes tokens and always stores the rotated refresh token', async () => {
    reply('token', { body: tokenRefresh });
    expect(await tiktokProvider.refreshTokens(TOKENS)).toEqual({
      accessToken: 'fixture-access-rotated',
      refreshToken: 'fixture-refresh-rotated',
      expiresAt: new Date('2026-03-21T12:00:00Z'),
      scopes: tokenRefresh.scope.split(','),
    });
    expect(Object.fromEntries(callsTo('token')[0]?.init.body as URLSearchParams)).toEqual({
      client_key: 'fixture-key',
      client_secret: 'fixture-secret',
      grant_type: 'refresh_token',
      refresh_token: 'fixture-refresh',
    });
  });

  it('keeps stored scopes when refresh omits scope, and requires a new refresh token', async () => {
    reply('token', {
      body: {
        open_id: OPEN_ID,
        access_token: 'new-access',
        expires_in: 86400,
        refresh_token: 'new-refresh',
      },
    });
    expect(await tiktokProvider.refreshTokens(TOKENS)).toMatchObject({
      refreshToken: 'new-refresh',
      scopes: TOKENS.scopes,
    });

    reply('token', {
      body: { open_id: OPEN_ID, access_token: 'new-access', expires_in: 86400 },
    });
    expect(await failure(tiktokProvider.refreshTokens(TOKENS))).toMatchObject({
      kind: 'auth',
      message: 'TikTok did not return a refresh token',
    });
  });

  it('maps invalid_grant to auth in both HTTP 400 and HTTP 200 error bodies', async () => {
    reply('token', { status: 400, body: errors.invalidGrant });
    expect(await failure(tiktokProvider.refreshTokens(TOKENS))).toMatchObject({
      kind: 'auth',
      message: 'HTTP 400 error:invalid_grant',
    });

    reply('token', { status: 200, body: errors.invalidGrant });
    expect(await failure(tiktokProvider.refreshTokens(TOKENS))).toMatchObject({
      kind: 'auth',
      message: 'HTTP 200 error:invalid_grant',
    });
  });

  it.each([
    ['invalidClient', 401, 'permanent', 'HTTP 401 error:invalid_client'],
    ['temporarilyUnavailable', 503, 'temporary', 'HTTP 503 error:temporarily_unavailable'],
    ['serverError', 200, 'temporary', 'HTTP 200 error:server_error'],
  ] as const)('maps OAuth %s (%i) to %s', async (name, status, kind, message) => {
    reply('token', { status, body: errors[name] });
    expect(await failure(tiktokProvider.refreshTokens(TOKENS))).toMatchObject({ kind, message });
  });

  it('asks to reconnect when refreshing without a refresh token', async () => {
    expect(
      await failure(tiktokProvider.refreshTokens({ accessToken: 'fixture-access', scopes: [] })),
    ).toMatchObject({ kind: 'auth' });
    expect(calls).toHaveLength(0);
  });

  it('fails with a typed error when credentials are missing', async () => {
    env.current = {};
    expect(await failure(tiktokProvider.refreshTokens(TOKENS))).toMatchObject({
      kind: 'permanent',
      message: 'TikTok is not configured',
    });
  });
});
