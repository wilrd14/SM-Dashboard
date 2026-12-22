import { afterEach, beforeEach, vi } from 'vitest';

import { ProviderError, type TokenSet } from '../types';
import analytics from './__fixtures__/analytics.json';
import channel from './__fixtures__/channel.json';
import token from './__fixtures__/token.json';
import uploads1 from './__fixtures__/uploads-page-1.json';
import uploads2 from './__fixtures__/uploads-page-2.json';
import uploads3 from './__fixtures__/uploads-page-3.json';
import videos from './__fixtures__/videos.json';

export const env: { current: { GOOGLE_CLIENT_ID?: string; GOOGLE_CLIENT_SECRET?: string } } = {
  current: {},
};

export const CHANNEL_ID = 'UCfixture0000000000000001';
export const TOKENS: TokenSet = {
  accessToken: 'fixture-access',
  refreshToken: 'fixture-refresh',
  scopes: ['stored-scope'],
};

type Reply = { status?: number; body: unknown };
type Route = 'token' | 'channels' | 'playlistItems' | 'videos' | 'reports';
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

/** Fakes the clock, the credentials and Google before each test of the file. */
export function setupFakeGoogle(): void {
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
}
