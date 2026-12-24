import { afterEach, beforeEach, vi } from 'vitest';

import { ProviderError, type TokenSet } from '../types';
import token from './__fixtures__/token.json';
import tokenRefresh from './__fixtures__/token-refresh.json';
import userInfo from './__fixtures__/user-info.json';
import userStats from './__fixtures__/user-stats.json';
import videos1 from './__fixtures__/videos-page-1.json';
import videos2 from './__fixtures__/videos-page-2.json';

export const env: { current: { TIKTOK_CLIENT_KEY?: string; TIKTOK_CLIENT_SECRET?: string } } = {
  current: {},
};

export const OPEN_ID = 'fixture-open-id-0001';
export const TOKENS: TokenSet = {
  accessToken: 'fixture-access',
  refreshToken: 'fixture-refresh',
  scopes: ['user.info.basic', 'user.info.profile', 'user.info.stats', 'video.list'],
};

type Reply = { status?: number; body: unknown; headers?: HeadersInit };
type Route = 'token' | 'user/info' | 'video/list';
const replies = new Map<Route, Reply[]>();
export const calls: { route: Route; url: URL; init: RequestInit }[] = [];

function routeOf(url: URL): Route {
  if (url.pathname.includes('/v2/oauth/token/')) {
    return 'token';
  }
  if (url.pathname.includes('/v2/user/info/')) {
    return 'user/info';
  }
  return 'video/list';
}

/** Queues answers for an endpoint; the last one repeats. */
export function reply(route: Route, ...answers: Reply[]): void {
  replies.set(route, answers);
}

export function callsTo(route: Route) {
  return calls.filter((call) => call.route === route);
}

export async function failure(action: Promise<unknown>): Promise<ProviderError> {
  const error = await action.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof ProviderError)) {
    throw new Error('Expected a ProviderError');
  }
  return error;
}

/** Fakes the clock, credentials and TikTok API endpoints before each test. */
export function setupFakeTikTok(): void {
  beforeEach(() => {
    env.current = { TIKTOK_CLIENT_KEY: 'fixture-key', TIKTOK_CLIENT_SECRET: 'fixture-secret' };
    vi.useFakeTimers({ now: new Date('2026-03-20T12:00:00Z'), toFake: ['Date'] });
    calls.length = 0;
    reply('token', { body: token });
    reply('user/info', { body: userInfo });
    reply('video/list', { body: videos1 }, { body: videos2 });
    vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
      const url = new URL(input);
      const route = routeOf(url);
      calls.push({ route, url, init });
      const queue = replies.get(route) ?? [];
      const answer = queue.length > 1 ? queue.shift() : queue[0];
      const body = typeof answer?.body === 'string' ? answer.body : JSON.stringify(answer?.body);
      return new Response(body, { status: answer?.status ?? 200, headers: answer?.headers });
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
}

export { token, tokenRefresh, userInfo, userStats, videos1, videos2 };
