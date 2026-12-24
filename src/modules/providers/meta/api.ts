import { z } from 'zod';

import { logger } from '@/shared/lib/logger';

import { providerFetch } from '../http';
import { ProviderError, type ProviderErrorKind } from '../types';
import type { pagingSchema } from './schemas';

export const GRAPH_VERSION = 'v27.0';
// The versioned Graph API documents this current path format: https://developers.facebook.com/docs/graph-api/guides/versioning
const GRAPH_URL = `https://graph.facebook.com/${GRAPH_VERSION}`;
// Meta paging: https://developers.facebook.com/docs/graph-api/results/
const MAX_PAGES = 10;
// Page feed permits at most 100 posts; other cursor edges accept a request limit: https://developers.facebook.com/docs/graph-api/reference/page/published_posts/
const PAGE_SIZE = '100';

export async function parseJson<Schema extends z.ZodType>(response: Response, schema: Schema) {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ProviderError('temporary', 'Unexpected response from Meta');
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ProviderError('permanent', 'Unexpected response from Meta');
  }
  return parsed.data;
}

// Codes: https://developers.facebook.com/docs/graph-api/guides/error-handling/
// Limits: https://developers.facebook.com/docs/graph-api/overview/rate-limiting/
const KIND_BY_CODE = new Map<number, ProviderErrorKind>([
  [102, 'auth'],
  [190, 'auth'],
  [4, 'rate_limited'],
  [17, 'rate_limited'],
  [32, 'rate_limited'],
  [341, 'rate_limited'],
  [613, 'rate_limited'],
  [80001, 'rate_limited'],
  [80002, 'rate_limited'],
  [1, 'temporary'],
  [2, 'temporary'],
  [368, 'temporary'],
]);

/** `providerFetch` with the kind of failure that the Meta code tells, whatever the HTTP status. */
export async function metaFetch(url: URL, init?: RequestInit): Promise<Response> {
  try {
    return await providerFetch(url, init);
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    const { message, status, retryAfterSeconds } = error;
    const code = Number(/\bcode:(\d+)/.exec(message)?.[1]);
    // Any other 401 or 403 is a permission or the app itself: a new token does not fix it.
    const fallback = error.kind === 'auth' ? 'permanent' : error.kind;
    // Without `cause`: a network error can carry the URL, which has the secret when asking for tokens.
    throw new ProviderError(KIND_BY_CODE.get(code) ?? fallback, message, {
      status,
      retryAfterSeconds,
    });
  }
}

export async function apiGet<Schema extends z.ZodType>(
  path: string,
  params: Record<string, string>,
  accessToken: string,
  schema: Schema,
): Promise<z.output<Schema>> {
  const url = new URL(`${GRAPH_URL}/${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await metaFetch(url, { headers: { authorization: `Bearer ${accessToken}` } });
  return parseJson(response, schema);
}

export async function pagedGet<
  Schema extends z.ZodType<{ paging?: z.output<typeof pagingSchema> }>,
>(
  path: string,
  params: Record<string, string>,
  accessToken: string,
  schema: Schema,
): Promise<z.output<Schema>[]> {
  const pages: z.output<Schema>[] = [];
  let query: Record<string, string> = { ...params, limit: PAGE_SIZE };
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const data = await apiGet(path, query, accessToken, schema);
    pages.push(data);
    // Only `next` tells whether there are more: time paging has no cursors, and a page can be empty.
    if (!data.paging?.next) return pages;
    // Only its parameters are used: its host is not ours to trust, and it can carry the token.
    const { searchParams } = new URL(data.paging.next);
    searchParams.delete('access_token');
    query = Object.fromEntries(searchParams);
  }
  logger.warn('Meta list cut at the page cap', { path, pages: MAX_PAGES });
  return pages;
}

/** Insights need one request per post or day, so only a few run at a time. */
const INSIGHTS_BATCH = 5;

export async function inBatches<Item, Result>(
  items: Item[],
  request: (item: Item) => Promise<Result>,
): Promise<Result[]> {
  const results: Result[] = [];
  for (let start = 0; start < items.length; start += INSIGHTS_BATCH) {
    results.push(...(await Promise.all(items.slice(start, start + INSIGHTS_BATCH).map(request))));
  }
  return results;
}

/** Uses the fallback when Meta refuses a request for good. Any other failure still propagates. */
export async function unlessPermanent<Value, Fallback>(
  request: Promise<Value>,
  fallback: (error: ProviderError) => Fallback,
): Promise<Value | Fallback> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof ProviderError && error.kind === 'permanent') return fallback(error);
    throw error;
  }
}
