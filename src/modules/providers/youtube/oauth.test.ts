import { createHash } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import { NoAccountsError } from '../errors';
import { youtubeProvider } from '.';
import errors from './__fixtures__/errors.json';
import token from './__fixtures__/token.json';
import {
  callsTo,
  calls,
  CHANNEL_ID,
  env,
  failure,
  reply,
  TOKENS,
  setupFakeGoogle,
} from './test-helpers';

vi.mock('@/shared/config/env', async () => {
  const { env } = await import('./test-helpers');
  return { getEnv: () => env.current };
});

const REDIRECT_URI = 'http://localhost:3000/api/connect/youtube/callback';
const VERIFIER = 'v'.repeat(43);

function exchange() {
  return youtubeProvider.exchangeCode({
    code: 'fixture-code',
    redirectUri: REDIRECT_URI,
    codeVerifier: VERIFIER,
  });
}

setupFakeGoogle();

describe('configuration', () => {
  it('needs both credentials', () => {
    expect(youtubeProvider.isConfigured()).toBe(true);
    env.current = { GOOGLE_CLIENT_ID: 'fixture-client' };
    expect(youtubeProvider.isConfigured()).toBe(false);
    env.current = {};
    expect(youtubeProvider.isConfigured()).toBe(false);
  });

  it('reports only the metrics YouTube really gives', () => {
    expect(youtubeProvider.capabilities.metrics).toEqual({
      followers: true,
      impressions: true,
      reach: false,
      engagements: true,
      profileViews: false,
    });
  });
});

describe('OAuth', () => {
  it('asks for offline access with PKCE and read-only scopes', () => {
    const url = new URL(
      youtubeProvider.getAuthorizationUrl({
        state: 'fixture-state',
        redirectUri: REDIRECT_URI,
        codeVerifier: VERIFIER,
      }),
    );
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'fixture-client',
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      scope:
        'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly',
      state: 'fixture-state',
      access_type: 'offline',
      prompt: 'consent',
      code_challenge: createHash('sha256').update(VERIFIER).digest('base64url'),
      code_challenge_method: 'S256',
    });
  });

  it('exchanges the code and reads the channel', async () => {
    const [result] = await exchange();
    expect(result).toEqual({
      tokens: {
        accessToken: 'fixture-access',
        refreshToken: 'fixture-refresh',
        expiresAt: new Date('2026-03-20T13:00:00Z'),
        scopes: token.scope.split(' '),
      },
      profile: {
        externalId: CHANNEL_ID,
        handle: 'canal-de-prueba',
        displayName: 'Canal de prueba',
        avatarUrl: 'https://example.com/avatar-240.jpg',
        profileUrl: `https://www.youtube.com/channel/${CHANNEL_ID}`,
      },
    });
    const [request] = callsTo('token');
    expect(request?.init.method).toBe('POST');
    expect(Object.fromEntries(request?.init.body as URLSearchParams)).toEqual({
      client_id: 'fixture-client',
      client_secret: 'fixture-secret',
      grant_type: 'authorization_code',
      code: 'fixture-code',
      code_verifier: VERIFIER,
      redirect_uri: REDIRECT_URI,
    });
    expect(callsTo('channels')[0]?.url.searchParams.get('mine')).toBe('true');
    expect(callsTo('channels')[0]?.init.headers).toEqual({
      authorization: 'Bearer fixture-access',
    });
  });

  it('accepts a new channel without handle or avatar', async () => {
    const snippet = { title: 'Canal nuevo', thumbnails: { default: { url: '' } } };
    reply('channels', { body: { items: [{ id: CHANNEL_ID, snippet }] } });
    const [account] = await exchange();
    expect(account?.profile).toMatchObject({ handle: 'Canal nuevo', avatarUrl: undefined });
  });

  it('names the permission the user did not grant', async () => {
    const scope = 'https://www.googleapis.com/auth/youtube.readonly';
    reply('token', { body: { ...token, scope } });
    expect(await failure(exchange())).toMatchObject({
      kind: 'auth',
      message: 'Google permissions not granted: yt-analytics.readonly',
    });
    expect(callsTo('channels')).toHaveLength(0);
  });

  it('rejects an answer without a refresh token', async () => {
    reply('token', { body: { ...token, refresh_token: undefined } });
    expect(await failure(exchange())).toMatchObject({
      kind: 'auth',
      message: 'Google did not return a refresh token',
    });
  });

  it.each([
    ['an empty list', { body: { pageInfo: { totalResults: 0 } } }],
    ['youtubeSignupRequired', { status: 401, body: errors.noChannel }],
  ])('explains a Google account without a channel (%s)', async (_name, answer) => {
    reply('channels', answer);
    const error = await failure(exchange());
    expect(error).toBeInstanceOf(NoAccountsError);
    expect(error).toMatchObject({
      kind: 'permanent',
      message: 'The Google account has no YouTube channel',
    });
  });

  it('refreshes and keeps the refresh token and scopes Google does not repeat', async () => {
    reply('token', { body: { access_token: 'new-access', expires_in: 3600 } });
    expect(await youtubeProvider.refreshTokens(TOKENS)).toEqual({
      accessToken: 'new-access',
      refreshToken: 'fixture-refresh',
      expiresAt: new Date('2026-03-20T13:00:00Z'),
      scopes: ['stored-scope'],
    });
    expect(Object.fromEntries(callsTo('token')[0]?.init.body as URLSearchParams)).toEqual({
      client_id: 'fixture-client',
      client_secret: 'fixture-secret',
      grant_type: 'refresh_token',
      refresh_token: 'fixture-refresh',
    });
  });

  it('maps a revoked grant to auth', async () => {
    reply('token', { status: 400, body: errors.invalidGrant });
    expect(await failure(youtubeProvider.refreshTokens(TOKENS))).toMatchObject({
      kind: 'auth',
      message: 'HTTP 400 error:invalid_grant',
    });
  });

  it('does not blame the user for wrong app credentials', async () => {
    reply('token', { status: 401, body: errors.invalidClient });
    expect(await failure(youtubeProvider.refreshTokens(TOKENS))).toMatchObject({
      kind: 'permanent',
      message: 'HTTP 401 error:invalid_client',
    });
  });

  it('asks to reconnect when there is no refresh token', async () => {
    const tokens = { accessToken: 'fixture-access', scopes: [] };
    expect(await failure(youtubeProvider.refreshTokens(tokens))).toMatchObject({ kind: 'auth' });
    expect(calls).toHaveLength(0);
  });

  it('fails with a typed error when it is not configured', async () => {
    env.current = {};
    expect(await failure(youtubeProvider.refreshTokens(TOKENS))).toMatchObject({
      kind: 'permanent',
      message: 'YouTube is not configured',
    });
  });
});
