import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { facebookProvider, instagramProvider } from '.';
import { ProviderError } from '../types';
import insights from './__fixtures__/insights.json';
import facebookPostInsights from './__fixtures__/fb-post-insights.json';
import instagramPostInsights from './__fixtures__/ig-media-insights.json';
import instagramMedia from './__fixtures__/ig-media.json';
import instagramProfile from './__fixtures__/instagram-profile.json';
import longToken from './__fixtures__/long-token.json';
import pagePosts from './__fixtures__/page-posts.json';
import pages from './__fixtures__/pages.json';
import shortToken from './__fixtures__/short-token.json';

const env: { current: Record<string, string> } = { current: {} };
vi.mock('@/shared/config/env', () => ({ getEnv: () => env.current }));

type Reply = { status?: number; body: unknown };
const replies = new Map<string, Reply[]>();
const calls: { url: URL; init: RequestInit }[] = [];

function reply(route: string, ...answers: Reply[]): void {
  replies.set(route, answers);
}

function callsTo(path: string) {
  return calls.filter(({ url }) => url.pathname.endsWith(path));
}

function setup(): void {
  beforeEach(() => {
    env.current = { META_APP_ID: 'fixture-app', META_APP_SECRET: 'fixture-secret' };
    calls.length = 0;
    replies.clear();
    reply('oauth/access_token', { body: shortToken }, { body: longToken });
    reply('me/accounts', { body: pages });
    reply('/ig-1', { body: instagramProfile });
    reply('/insights', { body: insights });
    reply('/media', { body: instagramMedia });
    reply('/media-1/insights', { body: instagramPostInsights });
    reply('/published_posts', { body: pagePosts });
    reply('page-1_post-1/insights', { body: facebookPostInsights });
    vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
      const url = new URL(input);
      calls.push({ url, init });
      const match = [...replies.keys()]
        .sort((a, b) => b.length - a.length)
        .find((route) => url.pathname.endsWith(route));
      const queue = match ? replies.get(match) : undefined;
      const answer = queue && queue.length > 1 ? queue.shift() : queue?.[0];
      const body = typeof answer?.body === 'string' ? answer.body : JSON.stringify(answer?.body);
      return new Response(body, { status: answer?.status ?? 200 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());
}

function exchange(provider: typeof facebookProvider | typeof instagramProvider) {
  return provider.exchangeCode({
    code: 'fixture-code',
    redirectUri: 'https://app.test/callback',
    codeVerifier: 'ignored',
  });
}

async function failure(action: Promise<unknown>): Promise<ProviderError> {
  const error = await action.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof ProviderError)) throw new Error('Expected ProviderError');
  return error;
}

setup();

describe('Meta provider registration and configuration', () => {
  it('exposes separate platforms and read-only capabilities', () => {
    expect(instagramProvider.platform).toBe('instagram');
    expect(facebookProvider.platform).toBe('facebook');
    expect(instagramProvider.capabilities.metrics).toEqual({
      followers: true,
      impressions: false,
      reach: true,
      engagements: false,
      profileViews: false,
    });
    expect(facebookProvider.capabilities.metrics).toEqual({
      followers: true,
      impressions: false,
      reach: false,
      engagements: false,
      profileViews: true,
    });
  });

  it('does not require credentials just to report configuration', () => {
    expect(instagramProvider.isConfigured()).toBe(true);
    env.current = {};
    expect(instagramProvider.isConfigured()).toBe(false);
    expect(facebookProvider.isConfigured()).toBe(false);
  });

  it('requests read-only scopes and exchanges the code for a long-lived token', async () => {
    const url = new URL(
      instagramProvider.getAuthorizationUrl({
        state: 'state',
        redirectUri: 'https://app.test/callback',
        codeVerifier: 'ignored',
      }),
    );
    expect(url.origin + url.pathname).toBe('https://www.facebook.com/v27.0/dialog/oauth');
    expect(url.searchParams.get('scope')).toContain('pages_show_list');
    expect(url.searchParams.get('scope')).not.toMatch(/publish|manage_posts|ads_management/);
    const result = await exchange(instagramProvider);
    expect(result).toHaveLength(1);
    expect(result[0]?.tokens.accessToken).toBe('fixture-page-1');
    expect(result[0]?.tokens.scopes).toContain('instagram_manage_insights');
    expect(result[0]?.profile.externalId).toBe('ig-1');
    expect(callsTo('oauth/access_token')).toHaveLength(2);
    expect(callsTo('oauth/access_token')[1]?.url.searchParams.get('grant_type')).toBe(
      'fb_exchange_token',
    );
  });

  it('returns only Pages for Facebook, each with its own Page token', async () => {
    const result = await exchange(facebookProvider);
    expect(result.map(({ profile, tokens }) => [profile.externalId, tokens.accessToken])).toEqual([
      ['page-1', 'fixture-page-1'],
      ['page-2', 'fixture-page-2'],
    ]);
    expect(callsTo('ig-1')).toHaveLength(0);
  });

  it('refreshes the long-lived user token and returns the matching Page token', async () => {
    reply('oauth/access_token', {
      body: { access_token: 'fixture-refreshed-user', expires_in: 5184000 },
    });
    const tokens = {
      accessToken: 'old-page-token',
      refreshToken: JSON.stringify({ userAccessToken: 'fixture-long', pageId: 'page-2' }),
      scopes: ['pages_read_engagement'],
    };
    const refreshed = await facebookProvider.refreshTokens(tokens);
    expect(refreshed.accessToken).toBe('fixture-page-2');
    expect(refreshed.scopes).toEqual(['pages_read_engagement']);
    expect(JSON.parse(refreshed.refreshToken ?? '{}')).toEqual({
      userAccessToken: 'fixture-refreshed-user',
      pageId: 'page-2',
    });
    expect(callsTo('oauth/access_token')[0]?.url.searchParams.get('fb_exchange_token')).toBe(
      'fixture-long',
    );
    expect(callsTo('me/accounts')[0]?.url.searchParams.get('fields')).toBe('id,access_token');
  });

  it('requires reconnect when prior connections have no refresh token', async () => {
    const error = await failure(
      facebookProvider.refreshTokens({ accessToken: 'page-token', scopes: [] }),
    );
    expect(error.kind).toBe('auth');
    expect(calls).toHaveLength(0);
  });

  it('returns empty accounts when the user has no Pages', async () => {
    reply('me/accounts', { body: { data: [] } });
    expect(await exchange(instagramProvider)).toEqual([]);
  });
});

describe('Meta read operations', () => {
  it('returns supported Instagram daily metrics and leaves impressions undefined', async () => {
    const result = await instagramProvider.fetchDailyMetrics(
      { accessToken: 'fixture-page-1', scopes: [] },
      'ig-1',
      '2026-03-19',
      '2026-03-20',
    );
    expect(result).toEqual([{ date: '2026-03-19', reach: 42 }, { date: '2026-03-20', followers: 123 }]);
    expect(result[0]?.impressions).toBeUndefined();
    expect(callsTo('/insights')[0]?.url.searchParams.get('metric')).toBe('reach');
    expect(callsTo('/insights')[0]?.url.searchParams.get('metric_type')).toBe('time_series');
  });

  it('returns supported Facebook daily metrics and does not fill unavailable values with zero', async () => {
    reply('/insights', {
      body: {
        data: [
          { name: 'page_follows', values: [{ value: 4, end_time: '2026-03-20T00:00:00+0000' }] },
          {
            name: 'page_views_total',
            values: [{ value: 6, end_time: '2026-03-20T00:00:00+0000' }],
          },
        ],
      },
    });
    const result = await facebookProvider.fetchDailyMetrics(
      { accessToken: 'fixture-page-1', scopes: [] },
      'page-1',
      '2026-03-19',
      '2026-03-20',
    );
    expect(result).toEqual([{ date: '2026-03-19', followers: 4, profileViews: 6 }]);
    expect(result[0]?.engagements).toBeUndefined();
  });

  it('reads recent Instagram posts and filters older media', async () => {
    const result = await instagramProvider.fetchRecentPosts(
      { accessToken: 'fixture-page-1', scopes: [] },
      'ig-1',
      new Date('2026-03-18T00:00:00Z'),
    );
    expect(result[0]).toMatchObject({
      externalId: 'media-1',
      mediaType: 'image',
      metrics: { likes: 5, views: 71, reach: 33, saves: 4, shares: 2 },
    });
    expect(result[0]?.metrics.impressions).toBeUndefined();
    expect(callsTo('/media-1/insights')[0]?.url.searchParams.get('metric')).toContain('views');
  });

  it('reads only published Facebook posts and maps attachments', async () => {
    const result = await facebookProvider.fetchRecentPosts(
      { accessToken: 'fixture-page-1', scopes: [] },
      'page-1',
      new Date('2026-03-18T00:00:00Z'),
    );
    expect(result[0]).toMatchObject({
      externalId: 'page-1_post-1',
      mediaType: 'image',
      metrics: { likes: 8, comments: 2, shares: 3, views: 18 },
    });
    expect(result[0]?.metrics.impressions).toBeUndefined();
    expect(callsTo('/published_posts')).toHaveLength(1);
    expect(callsTo('/feed')).toHaveLength(0);
  });

  it('follows cursor pagination and stops at the fixed page cap', async () => {
    reply(
      '/media',
      ...Array.from({ length: 11 }, () => ({
        body: { data: [], paging: { cursors: { after: 'next' } } },
      })),
    );
    await instagramProvider.fetchRecentPosts(
      { accessToken: 'fixture-page-1', scopes: [] },
      'ig-1',
      new Date('2026-03-18T00:00:00Z'),
    );
    expect(callsTo('/media')).toHaveLength(10);
  });

  it('returns an empty list when the feed is empty', async () => {
    reply('/published_posts', { body: { data: [] } });
    await expect(
      facebookProvider.fetchRecentPosts(
        { accessToken: 'fixture-page-1', scopes: [] },
        'page-1',
        new Date('2026-03-18T00:00:00Z'),
      ),
    ).resolves.toEqual([]);
  });
});

describe('Meta errors', () => {
  it.each([
    [190, 'auth'],
    [4, 'rate_limited'],
    [17, 'rate_limited'],
    [32, 'rate_limited'],
    [613, 'rate_limited'],
    [80001, 'rate_limited'],
    [80002, 'rate_limited'],
  ] as const)('maps Meta code %s to %s without exposing response text', async (code, kind) => {
    reply('/insights', {
      status: 400,
      body: { error: { type: 'OAuthException', code, message: 'private-token-and-caption' } },
    });
    const error = await failure(
      instagramProvider.fetchDailyMetrics(
        { accessToken: 'fixture-page-1', scopes: [] },
        'ig-1',
        '2026-03-19',
        '2026-03-20',
      ),
    );
    expect(error.kind).toBe(kind);
    expect(error.message).not.toContain('private-token-and-caption');
    expect(error.cause).toBeUndefined();
  });

  it('classifies non-JSON and malformed successful responses without including their content', async () => {
    reply('/insights', { body: 'private-token <html>' });
    const error = await failure(
      instagramProvider.fetchDailyMetrics(
        { accessToken: 'fixture-page-1', scopes: [] },
        'ig-1',
        '2026-03-19',
        '2026-03-20',
      ),
    );
    expect(error.kind).toBe('temporary');
    expect(error.message).toBe('Unexpected response from Meta');
    expect(error.cause).toBeUndefined();
    reply('/insights', { body: { data: [{ name: 5 }] } });
    const malformed = await failure(
      instagramProvider.fetchDailyMetrics(
        { accessToken: 'fixture-page-1', scopes: [] },
        'ig-1',
        '2026-03-19',
        '2026-03-20',
      ),
    );
    expect(malformed).toMatchObject({
      kind: 'permanent',
      message: 'Unexpected response from Meta',
    });
  });

  it('does not classify an app credential failure as auth', async () => {
    reply('oauth/access_token', { status: 401, body: { error: { code: 101, message: 'secret' } } });
    const error = await failure(exchange(facebookProvider));
    expect(error.kind).toBe('permanent');
    expect(error.message).toBe('Meta token request failed');
  });

  it('maps code 190 from the OAuth token endpoint to auth', async () => {
    reply('oauth/access_token', {
      status: 400,
      body: { error: { code: 190, message: 'private token text' } },
    });
    const error = await failure(exchange(facebookProvider));
    expect(error.kind).toBe('auth');
    expect(error.message).toBe('Meta token request failed');
    expect(error.cause).toBeUndefined();
  });
});
