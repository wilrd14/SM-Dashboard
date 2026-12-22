import { createHash } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProviderError, type TokenSet } from '../types';
import analytics from './__fixtures__/analytics.json';
import channel from './__fixtures__/channel.json';
import errors from './__fixtures__/errors.json';
import token from './__fixtures__/token.json';
import uploads1 from './__fixtures__/uploads-page-1.json';
import uploads2 from './__fixtures__/uploads-page-2.json';
import uploads3 from './__fixtures__/uploads-page-3.json';
import videos from './__fixtures__/videos.json';

const env = vi.hoisted(() => ({
  current: {} as { GOOGLE_CLIENT_ID?: string; GOOGLE_CLIENT_SECRET?: string },
}));
vi.mock('@/shared/config/env', () => ({ getEnv: () => env.current }));

const { youtubeProvider } = await import('./index');

const CHANNEL_ID = 'UCfixture0000000000000001';
const REDIRECT_URI = 'http://localhost:3000/api/connect/youtube/callback';
const VERIFIER = 'v'.repeat(43);
const TOKENS: TokenSet = {
  accessToken: 'fixture-access',
  refreshToken: 'fixture-refresh',
  scopes: ['stored-scope'],
};

type Reply = { status?: number; body: unknown };
type Route = 'token' | 'channels' | 'playlistItems' | 'videos' | 'reports';
const replies = new Map<Route, Reply[]>();
const calls: { route: Route; url: URL; init: RequestInit }[] = [];

/** Queues answers for an endpoint; the last one repeats. */
function reply(route: Route, ...answers: Reply[]): void {
  replies.set(route, answers);
}

function callsTo(route: Route) {
  return calls.filter((call) => call.route === route);
}

async function failure(action: Promise<unknown>): Promise<ProviderError> {
  const error = await action.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof ProviderError)) {
    throw new Error('Expected a ProviderError');
  }
  return error;
}

function exchange() {
  return youtubeProvider.exchangeCode({
    code: 'fixture-code',
    redirectUri: REDIRECT_URI,
    codeVerifier: VERIFIER,
  });
}

function dailyMetrics(from = '2026-03-14', to = '2026-03-20') {
  return youtubeProvider.fetchDailyMetrics(TOKENS, CHANNEL_ID, from, to);
}

function recentPosts(since = '2026-03-01T00:00:00Z') {
  return youtubeProvider.fetchRecentPosts(TOKENS, CHANNEL_ID, new Date(since));
}

beforeEach(() => {
  env.current = { GOOGLE_CLIENT_ID: 'fixture-client', GOOGLE_CLIENT_SECRET: 'fixture-secret' };
  vi.useFakeTimers({ now: new Date('2026-03-20T12:00:00Z'), toFake: ['Date'] });
  calls.length = 0;
  reply('token', { body: token });
  reply('channels', { body: channel });
  reply('playlistItems', { body: uploads1 }, { body: uploads2 }, { body: uploads3 });
  reply('videos', { body: videos });
  reply('reports', { body: analytics });
  vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(input);
    const route = url.pathname.split('/').at(-1) as Route;
    calls.push({ route, url, init });
    const queue = replies.get(route) ?? [];
    const answer = queue.length > 1 ? queue.shift() : queue[0];
    const body = typeof answer?.body === 'string' ? answer.body : JSON.stringify(answer?.body);
    return new Response(body, { status: answer?.status ?? 200 });
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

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
      impressions: false,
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
    const result = await exchange();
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
    const { profile } = await exchange();
    expect(profile).toMatchObject({ handle: 'Canal nuevo', avatarUrl: undefined });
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
    expect(await failure(exchange())).toMatchObject({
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

describe('fetchDailyMetrics', () => {
  it('returns the reported days and puts the subscriber count only on today', async () => {
    expect(await dailyMetrics()).toEqual([
      { date: '2026-03-16', engagements: 24 },
      { date: '2026-03-17', engagements: 0 },
      { date: '2026-03-20', followers: 12300 },
    ]);
    expect(Object.fromEntries(callsTo('reports')[0]?.url.searchParams ?? [])).toEqual({
      ids: `channel==${CHANNEL_ID}`,
      startDate: '2026-03-14',
      endDate: '2026-03-20',
      dimensions: 'day',
      metrics: 'likes,comments,shares',
    });
  });

  it('does not invent days when Analytics has no rows yet', async () => {
    reply('reports', { body: { ...analytics, rows: undefined } });
    expect(await dailyMetrics()).toEqual([{ date: '2026-03-20', followers: 12300 }]);
  });

  it('does not date the current count in a past range', async () => {
    const rows = await dailyMetrics('2026-03-10', '2026-03-17');
    expect(rows.map((row) => row.date)).toEqual(['2026-03-16', '2026-03-17']);
  });

  it('omits followers when the count is not returned', async () => {
    const statistics = { hiddenSubscriberCount: true };
    reply('channels', { body: { items: [{ id: CHANNEL_ID, statistics }] } });
    expect((await dailyMetrics()).every((row) => row.followers === undefined)).toBe(true);
  });

  it('fails when the channel no longer exists', async () => {
    reply('channels', { body: { items: [] } });
    expect(await failure(dailyMetrics())).toMatchObject({
      kind: 'permanent',
      message: 'YouTube channel not found',
    });
  });
});

describe('fetchRecentPosts', () => {
  it('pages the uploads until `since` and maps the published videos', async () => {
    const posts = await recentPosts();
    expect(posts.slice(0, 2)).toEqual([
      {
        externalId: 'video-0001',
        publishedAt: new Date('2026-03-20T10:00:00Z'),
        caption: 'Vídeo con estadísticas',
        permalink: 'https://www.youtube.com/watch?v=video-0001',
        mediaType: 'video',
        thumbnailUrl: 'https://example.com/v1-320.jpg',
        metrics: { views: 1500, likes: 120, comments: 0 },
      },
      {
        externalId: 'video-0002',
        publishedAt: new Date('2026-03-10T10:00:00Z'),
        caption: 'Vídeo con estadísticas ocultas',
        permalink: 'https://www.youtube.com/watch?v=video-0002',
        mediaType: 'video',
        thumbnailUrl: undefined,
        metrics: { views: 30, likes: undefined, comments: undefined },
      },
    ]);
    const ids = new Set(posts.map((post) => post.externalId));
    expect(ids).toEqual(new Set(['video-0001', 'video-0002']));
    expect(callsTo('playlistItems').map((call) => call.url.searchParams.get('pageToken'))).toEqual([
      null,
      'PAGE2',
      'PAGE3',
    ]);
    expect(callsTo('videos').map((call) => call.url.searchParams.get('id'))).toEqual([
      'video-0001,video-0002',
      'video-0003',
    ]);
  });

  it('costs 3 units when one page is enough', async () => {
    reply('playlistItems', { body: { ...uploads1, nextPageToken: undefined } });
    await recentPosts();
    expect(calls.map((call) => call.route)).toEqual(['channels', 'playlistItems', 'videos']);
  });

  it('stops at 10 pages', async () => {
    reply('playlistItems', { body: uploads1 });
    await recentPosts();
    expect(callsTo('playlistItems')).toHaveLength(10);
  });

  it('returns nothing for a channel without uploads', async () => {
    reply('playlistItems', { status: 404, body: errors.playlistNotFound });
    expect(await recentPosts()).toEqual([]);
    reply('channels', { body: { items: [{ id: CHANNEL_ID }] } });
    expect(await recentPosts()).toEqual([]);
  });
});

describe('API errors', () => {
  it.each([
    ['quotaExceeded', 403, 'rate_limited', 'HTTP 403 code:403 reason:quotaExceeded'],
    ['rateLimitExceeded', 403, 'rate_limited', 'HTTP 403 code:403 reason:rateLimitExceeded'],
    [
      'apiDisabled',
      403,
      'permanent',
      'HTTP 403 code:403 reason:accessNotConfigured status:PERMISSION_DENIED reason:SERVICE_DISABLED',
    ],
    [
      'missingScope',
      403,
      'auth',
      'HTTP 403 code:403 reason:insufficientPermissions status:PERMISSION_DENIED reason:ACCESS_TOKEN_SCOPE_INSUFFICIENT',
    ],
    ['forbidden', 403, 'auth', 'HTTP 403 code:403 reason:forbidden'],
    ['channelSuspended', 403, 'permanent', 'HTTP 403 code:403 reason:channelSuspended'],
    ['unknown', 403, 'permanent', 'HTTP 403 code:403'],
    ['expiredToken', 401, 'auth', 'HTTP 401 code:401 reason:authError status:UNAUTHENTICATED'],
  ] as const)('maps %s (%i) to %s', async (name, status, kind, message) => {
    for (const [route, action] of [
      ['channels', recentPosts],
      ['playlistItems', recentPosts],
      ['videos', recentPosts],
      ['reports', dailyMetrics],
    ] as const) {
      reply('channels', { body: channel });
      reply('playlistItems', { body: uploads1 });
      reply(route, { status, body: errors[name] });
      expect(await failure(action())).toMatchObject({ kind, status, message });
    }
  });

  it.each([
    ['not JSON', 'fixture-access <html>', 'temporary'],
    ['another shape', { items: [{ contentDetails: 'fixture-access' }] }, 'permanent'],
  ])('rejects a body with %s without quoting it', async (_name, body, kind) => {
    reply('channels', { body });
    const error = await failure(recentPosts());
    expect(error.kind).toBe(kind);
    expect(error.message).toBe('Unexpected response from Google');
    expect(error.cause).toBeUndefined();
  });
});
