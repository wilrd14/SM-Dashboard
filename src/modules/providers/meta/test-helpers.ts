import { afterEach, beforeEach, vi } from 'vitest';

import { logger } from '@/shared/lib/logger';

import { ProviderError, type TokenSet } from '../types';
import insights from './__fixtures__/insights.json';
import facebookPostInsights from './__fixtures__/fb-post-insights.json';
import instagramPostInsights from './__fixtures__/ig-media-insights.json';
import instagramMedia from './__fixtures__/ig-media.json';
import instagramProfile from './__fixtures__/instagram-profile.json';
import longToken from './__fixtures__/long-token.json';
import pagePosts from './__fixtures__/page-posts.json';
import pages from './__fixtures__/pages.json';
import permissions from './__fixtures__/permissions.json';
import shortToken from './__fixtures__/short-token.json';

export const env: { current: Record<string, string> } = { current: {} };
export const TOKENS: TokenSet = { accessToken: 'fixture-page-1', scopes: [] };

type Reply =
  { status?: number; body: unknown } | ((url: URL) => { status?: number; body: unknown });
const replies = new Map<string, Reply[]>();
export const calls: { url: URL; init: RequestInit }[] = [];

/** Queues answers for the end of a path or for a metric; the last one repeats. */
export function reply(route: string, ...answers: Reply[]): void {
  replies.set(route, answers);
}

export function callsTo(path: string) {
  return calls.filter(({ url }) => url.pathname.endsWith(path));
}

/** Fakes the credentials and Meta before each test of the file. */
export function setupFakeMeta(): void {
  beforeEach(() => {
    env.current = { META_APP_ID: 'fixture-app', META_APP_SECRET: 'fixture-secret' };
    calls.length = 0;
    replies.clear();
    vi.spyOn(logger, 'warn').mockReset();
    reply('oauth/access_token', { body: shortToken }, { body: longToken });
    reply('me/permissions', { body: permissions });
    reply('me/accounts', { body: pages });
    reply('/ig-1', { body: instagramProfile });
    reply('/insights', { body: insights });
    reply('/media', { body: instagramMedia });
    reply('/media-1/insights', { body: instagramPostInsights });
    reply('/published_posts', { body: pagePosts });
    reply('page-1_post-1/insights', { body: facebookPostInsights });
    vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
      const url = new URL(input);
      const metric = url.searchParams.get('metric');
      calls.push({ url, init });
      const match = [...replies.keys()]
        .sort((a, b) => b.length - a.length)
        .find((route) => url.pathname.endsWith(route) || metric === route);
      const queue = match ? replies.get(match) : undefined;
      const next = queue && queue.length > 1 ? queue.shift() : queue?.[0];
      const answer = typeof next === 'function' ? next(url) : next;
      const body = typeof answer?.body === 'string' ? answer.body : JSON.stringify(answer?.body);
      return new Response(body, { status: answer?.status ?? 200 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());
}

export async function failure(action: Promise<unknown>): Promise<ProviderError> {
  const error = await action.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof ProviderError)) throw new Error('Expected ProviderError');
  return error;
}
