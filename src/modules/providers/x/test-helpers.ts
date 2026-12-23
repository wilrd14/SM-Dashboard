import { afterEach, beforeEach, vi } from 'vitest';

import { ProviderError, type TokenSet } from '../types';
import me from './__fixtures__/me.json';
import posts1 from './__fixtures__/posts-page-1.json';
import posts2 from './__fixtures__/posts-page-2.json';
import token from './__fixtures__/token.json';

export const env: { current: { X_CLIENT_ID?: string; X_CLIENT_SECRET?: string } } = {
  current: {},
};

export const TOKENS: TokenSet = {
  accessToken: 'fixture-access',
  refreshToken: 'fixture-refresh',
  scopes: ['tweet.read', 'users.read', 'offline.access'],
};

type Reply = { status?: number; body: unknown; headers?: HeadersInit };
type Route = 'token' | 'me' | 'posts';
const ROUTES: Record<string, Route> = {
  'https://api.x.com/2/oauth2/token': 'token',
  'https://api.x.com/2/users/me': 'me',
  'https://api.x.com/2/users/2244994945/tweets': 'posts',
};
const replies = new Map<Route, Reply[]>();
export const calls: { route: Route; url: URL; init: RequestInit }[] = [];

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

/** Fakes the clock, the credentials and the X endpoints before each test. */
export function setupFakeX(): void {
  beforeEach(() => {
    env.current = { X_CLIENT_ID: 'fixture-id', X_CLIENT_SECRET: 'fixture-secret' };
    vi.useFakeTimers({ now: new Date('2026-03-20T12:00:00Z'), toFake: ['Date'] });
    calls.length = 0;
    reply('token', { body: token });
    reply('me', { body: me });
    reply('posts', { body: posts1 }, { body: posts2 });
    vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
      const url = new URL(input);
      const route = ROUTES[url.origin + url.pathname];
      if (!route) {
        throw new Error(`Unexpected request to ${url.pathname}`);
      }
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

export { me, posts1, token };
