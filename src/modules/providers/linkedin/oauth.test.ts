import { beforeEach, describe, expect, it, vi } from 'vitest';

import { linkedinProvider } from '.';
import { LINKEDIN_VERSION } from './api';
import acls2 from './__fixtures__/acls-page-2.json';
import errors from './__fixtures__/errors.json';
import organizations from './__fixtures__/organizations.json';
import token from './__fixtures__/token.json';
import { calls, callsTo, env, failure, reply, setupFakeLinkedIn, TOKENS } from './test-helpers';

vi.mock('@/shared/config/env', async () => {
  const { env } = await import('./test-helpers');
  return { getEnv: () => env.current };
});

const REDIRECT_URI = 'http://localhost:3000/api/connect/linkedin/callback';

function exchange() {
  return linkedinProvider.exchangeCode({
    code: 'fixture-code',
    redirectUri: REDIRECT_URI,
    codeVerifier: 'v'.repeat(43),
  });
}

setupFakeLinkedIn();

describe('configuration', () => {
  it('needs both credentials and does not fail without them', () => {
    expect(linkedinProvider.isConfigured()).toBe(true);
    env.current = { LINKEDIN_CLIENT_ID: 'fixture-client' };
    expect(linkedinProvider.isConfigured()).toBe(false);
    env.current = { LINKEDIN_CLIENT_SECRET: 'fixture-secret' };
    expect(linkedinProvider.isConfigured()).toBe(false);
    env.current = {};
    expect(linkedinProvider.isConfigured()).toBe(false);
  });

  it('reports the metrics LinkedIn gives', () => {
    expect(linkedinProvider.capabilities.metrics).toEqual({
      followers: true,
      impressions: true,
      reach: true,
      engagements: true,
      profileViews: true,
    });
  });

  it('fails with a typed error when it is not configured', async () => {
    env.current = {};
    expect(() =>
      linkedinProvider.getAuthorizationUrl({
        state: 's',
        redirectUri: REDIRECT_URI,
        codeVerifier: 'v',
      }),
    ).toThrow(
      expect.objectContaining({ kind: 'permanent', message: 'LinkedIn is not configured' }),
    );
    expect(await failure(exchange())).toMatchObject({ kind: 'permanent' });
    expect(calls).toHaveLength(0);
  });
});

describe('OAuth', () => {
  it('asks for the organization admin and organization read scopes', () => {
    const url = new URL(
      linkedinProvider.getAuthorizationUrl({
        state: 'fixture-state',
        redirectUri: REDIRECT_URI,
        codeVerifier: 'v'.repeat(43),
      }),
    );
    expect(url.origin + url.pathname).toBe('https://www.linkedin.com/oauth/v2/authorization');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code',
      client_id: 'fixture-client',
      redirect_uri: REDIRECT_URI,
      state: 'fixture-state',
      scope: 'rw_organization_admin r_organization_social',
    });
  });

  it('exchanges the code and sends the version header when reading the organizations', async () => {
    await exchange();
    const [request] = callsTo('token');
    expect(request?.url.href).toBe('https://www.linkedin.com/oauth/v2/accessToken');
    expect(request?.init.method).toBe('POST');
    expect(Object.fromEntries(request?.init.body as URLSearchParams)).toEqual({
      client_id: 'fixture-client',
      client_secret: 'fixture-secret',
      grant_type: 'authorization_code',
      code: 'fixture-code',
      redirect_uri: REDIRECT_URI,
    });
    expect(callsTo('acls')[0]?.init.headers).toEqual({
      authorization: 'Bearer fixture-access',
      'linkedin-version': LINKEDIN_VERSION,
      'x-restli-protocol-version': '2.0.0',
    });
    expect(LINKEDIN_VERSION).toBe('202611');
  });

  it('returns every administered organization once, each with the same token', async () => {
    const accounts = await exchange();
    const tokens = {
      accessToken: 'fixture-access',
      refreshToken: 'fixture-refresh',
      expiresAt: new Date('2026-05-19T12:00:00Z'),
      scopes: token.scope.split(','),
    };
    expect(accounts).toEqual([
      {
        tokens,
        profile: {
          externalId: '1001',
          handle: 'empresa-de-prueba',
          displayName: 'Empresa de prueba',
          profileUrl: 'https://www.linkedin.com/company/empresa-de-prueba',
        },
      },
      {
        tokens,
        profile: {
          externalId: '1002',
          handle: 'Marca de prueba',
          displayName: 'Marca de prueba',
          profileUrl: 'https://www.linkedin.com/company/1002',
        },
      },
    ]);
    expect(callsTo('acls').map((call) => call.url.searchParams.get('start'))).toEqual(['0', '10']);
    expect(callsTo('acls')[0]?.url.searchParams.get('role')).toBe('ADMINISTRATOR');
    expect(callsTo('acls')[0]?.url.searchParams.get('state')).toBe('APPROVED');
    expect(callsTo('organization').map((call) => call.url.pathname)).toEqual([
      '/rest/organizations/1001',
      '/rest/organizations/1002',
      '/rest/organizations/1005',
    ]);
  });

  it('returns no account when the user administers no organization', async () => {
    reply('acls', { body: { elements: [] } });
    expect(await exchange()).toEqual([]);
  });

  it('accepts an authorization without refresh token or scope', async () => {
    reply('token', { body: { access_token: 'fixture-access' } });
    const [account] = await exchange();
    expect(account?.tokens).toEqual({
      accessToken: 'fixture-access',
      refreshToken: undefined,
      expiresAt: undefined,
      scopes: ['rw_organization_admin', 'r_organization_social'],
    });
  });

  it('names the permission the user did not grant', async () => {
    reply('token', { body: { ...token, scope: 'r_organization_social' } });
    expect(await failure(exchange())).toMatchObject({
      kind: 'auth',
      message: 'LinkedIn permissions not granted: rw_organization_admin',
    });
  });

  it('keeps reading roles that come without role or state', async () => {
    reply('acls', { body: { elements: [{ organization: 'urn:li:organization:1002' }] } });
    expect((await exchange()).map((account) => account.profile.externalId)).toEqual(['1002']);
  });

  describe('with two administered organizations', () => {
    const forbidden = { status: 403, body: errors.forbidden };

    beforeEach(() => {
      const elements = ['1001', '1002'].map((id) => ({
        organization: `urn:li:organization:${id}`,
      }));
      reply('acls', { body: { elements } });
    });

    it('leaves out the one it cannot read and connects the other', async () => {
      reply('organization', forbidden, { body: organizations['1002'] });
      expect((await exchange()).map((account) => account.profile.externalId)).toEqual(['1002']);
    });

    it.each([
      ['every one is forbidden', forbidden],
      ['the other one was deleted', { status: 404, body: errors.notFound }],
    ])('passes on the 403 when %s', async (_name, second) => {
      reply('organization', forbidden, second);
      expect(await failure(exchange())).toMatchObject({ kind: 'permanent', status: 403 });
    });

    it.each([
      ['unauthorized', 401, 'auth'],
      ['rateLimit', 429, 'rate_limited'],
      ['serverError', 500, 'temporary'],
    ] as const)('passes on %s (%i) instead of leaving it out', async (name, status, kind) => {
      const answer = { status, body: errors[name], headers: { 'retry-after': '0' } };
      reply('organization', { body: organizations['1001'] }, answer);
      expect(await failure(exchange())).toMatchObject({ kind, status });
    });
  });

  it('stops when a page of roles comes back empty', async () => {
    reply('acls', { body: { elements: [], paging: { links: [{ rel: 'next' }] } } });
    expect(await exchange()).toEqual([]);
    expect(callsTo('acls')).toHaveLength(1);
  });

  it('stops reading roles at the page limit', async () => {
    const full = {
      ...acls2,
      paging: { links: [{ rel: 'next' }] },
    };
    reply('acls', { body: full });
    await exchange();
    expect(callsTo('acls')).toHaveLength(20);
  });

  it.each([
    ['invalidCode', 401, 'permanent', 'HTTP 401 error:invalid_request'],
    ['invalidClient', 401, 'permanent', 'HTTP 401 error:invalid_client'],
    ['invalidRedirectUri', 400, 'permanent', 'HTTP 400 error:invalid_redirect_uri'],
    ['rateLimit', 429, 'rate_limited', 'HTTP 429 status:429 code:TOO_MANY_REQUESTS'],
  ] as const)('maps the code exchange error %s to %s', async (name, status, kind, message) => {
    reply('token', { status, body: errors[name], headers: { 'retry-after': '0' } });
    expect(await failure(exchange())).toMatchObject({ kind, status, message });
  });
});

describe('refreshTokens', () => {
  it('refreshes and keeps the refresh token LinkedIn does not repeat', async () => {
    reply('token', { body: { access_token: 'new-access', expires_in: 3600 } });
    expect(await linkedinProvider.refreshTokens(TOKENS)).toEqual({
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

  it('asks to reconnect when there is no refresh token', async () => {
    const tokens = { accessToken: 'fixture-access', scopes: [] };
    expect(await failure(linkedinProvider.refreshTokens(tokens))).toMatchObject({ kind: 'auth' });
    expect(calls).toHaveLength(0);
  });

  it('keeps the scopes LinkedIn returns when refreshing', async () => {
    reply('token', {
      body: { access_token: 'new-access', expires_in: 3600, scope: 'rw_organization_admin' },
    });
    expect((await linkedinProvider.refreshTokens(TOKENS)).scopes).toEqual([
      'rw_organization_admin',
    ]);
  });

  it('maps an expired or revoked refresh token to auth', async () => {
    reply('token', { status: 400, body: errors.invalidRefreshToken });
    expect(await failure(linkedinProvider.refreshTokens(TOKENS))).toMatchObject({
      kind: 'auth',
      message: 'HTTP 400 error:invalid_request',
    });
  });

  it.each([
    ['invalidClient', 401, 'permanent'],
    ['invalidClientId', 401, 'permanent'],
    ['serverError', 500, 'temporary'],
  ] as const)('does not ask to reconnect for %s', async (name, status, kind) => {
    reply('token', { status, body: errors[name], headers: { 'retry-after': '0' } });
    expect(await failure(linkedinProvider.refreshTokens(TOKENS))).toMatchObject({ kind, status });
  });

  it('keeps a refresh failure without a known code as permanent', async () => {
    reply('token', { status: 400, body: { error: 'fixture-refresh' } });
    expect(await failure(linkedinProvider.refreshTokens(TOKENS))).toMatchObject({
      kind: 'permanent',
      message: 'HTTP 400',
    });
  });

  it('passes on a network failure', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('fetch failed');
    });
    expect(await failure(linkedinProvider.refreshTokens(TOKENS))).toMatchObject({
      kind: 'temporary',
    });
  });
});
