import { afterEach, beforeEach, vi } from 'vitest';

import { ProviderError, type TokenSet } from '../types';
import acls1 from './__fixtures__/acls-page-1.json';
import acls2 from './__fixtures__/acls-page-2.json';
import networkSize from './__fixtures__/network-size.json';
import organizations from './__fixtures__/organizations.json';
import pageStatistics from './__fixtures__/page-statistics.json';
import postStatistics from './__fixtures__/post-statistics.json';
import posts1 from './__fixtures__/posts-page-1.json';
import posts2 from './__fixtures__/posts-page-2.json';
import shareStatistics from './__fixtures__/share-statistics.json';
import token from './__fixtures__/token.json';

export const env: { current: { LINKEDIN_CLIENT_ID?: string; LINKEDIN_CLIENT_SECRET?: string } } = {
  current: {},
};

export const ORGANIZATION_ID = '1001';
export const TOKENS: TokenSet = {
  accessToken: 'fixture-access',
  refreshToken: 'fixture-refresh',
  scopes: ['stored-scope'],
};

export type Reply = { status?: number; body: unknown; headers?: HeadersInit };
export type Route =
  'token' | 'acls' | 'organization' | 'networkSizes' | 'shares' | 'postStats' | 'pages' | 'posts';
const replies = new Map<Route, Reply[]>();
export const calls: { route: Route; url: URL; init: RequestInit }[] = [];

/** Queues answers for an endpoint; the last one repeats. With no answer, the default returns. */
export function reply(route: Route, ...answers: Reply[]): void {
  if (answers.length === 0) {
    replies.delete(route);
  } else {
    replies.set(route, answers);
  }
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

function routeOf(url: URL): Route {
  const path = url.pathname;
  if (path.endsWith('/accessToken')) return 'token';
  if (path.endsWith('/organizationAcls')) return 'acls';
  if (path.includes('/organizations/')) return 'organization';
  if (path.includes('/networkSizes/')) return 'networkSizes';
  if (path.endsWith('/organizationPageStatistics')) return 'pages';
  if (path.endsWith('/posts')) return 'posts';
  if (url.search.includes('shares=') || url.search.includes('ugcPosts=')) return 'postStats';
  return 'shares';
}

function defaultBody(route: Route, url: URL): unknown {
  const known = organizations as Record<string, unknown>;
  switch (route) {
    case 'token':
      return token;
    case 'organization':
      return known[url.pathname.split('/').at(-1) ?? ''];
    case 'networkSizes':
      return networkSize;
    case 'pages':
      return pageStatistics;
    case 'posts':
      return posts2;
    case 'acls':
      return acls2;
    case 'postStats':
      return url.search.includes('ugcPosts=') ? postStatistics.ugcPosts : postStatistics.shares;
    default:
      return shareStatistics;
  }
}

/** Fakes the clock, the credentials and LinkedIn before each test of the file. */
export function setupFakeLinkedIn(): void {
  beforeEach(() => {
    env.current = {
      LINKEDIN_CLIENT_ID: 'fixture-client',
      LINKEDIN_CLIENT_SECRET: 'fixture-secret',
    };
    vi.useFakeTimers({ now: new Date('2026-03-20T12:00:00Z'), toFake: ['Date'] });
    calls.length = 0;
    replies.clear();
    reply('acls', { body: acls1 }, { body: acls2 });
    reply('posts', { body: posts1 }, { body: posts2 });
    vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
      const url = new URL(input);
      const route = routeOf(url);
      calls.push({ route, url, init });
      const queue = replies.get(route);
      let answer: Reply | undefined;
      if (queue && queue.length > 0) {
        answer = queue.length > 1 ? queue.shift() : queue[0];
      }
      if (!answer && route === 'organization' && defaultBody(route, url) === undefined) {
        answer = { status: 404, body: { status: 404, code: 'NOT_FOUND' } };
      }
      const raw = answer ? answer.body : defaultBody(route, url);
      const body = typeof raw === 'string' ? raw : JSON.stringify(raw);
      return new Response(body, { status: answer?.status ?? 200, headers: answer?.headers });
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
}
