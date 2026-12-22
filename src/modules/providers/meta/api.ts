import { z } from 'zod';

import { providerFetch } from '../http';
import { ProviderError } from '../types';
import type { pagingSchema } from './schemas';

export const GRAPH_VERSION = 'v27.0';
// The versioned Graph API documents this current path format: https://developers.facebook.com/docs/graph-api/guides/versioning
const GRAPH_URL = `https://graph.facebook.com/${GRAPH_VERSION}`;
// Meta cursor paging: https://developers.facebook.com/docs/graph-api/results/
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

function translateError(error: unknown): unknown {
  if (!(error instanceof ProviderError)) return error;
  const { message, status, retryAfterSeconds } = error;
  if (/\bcode:190\b/.test(message))
    return new ProviderError('auth', 'Meta access token is invalid', { status });
  if (/\bcode:(4|17|32|613|80001|80002)\b/.test(message)) {
    return new ProviderError('rate_limited', 'Meta rate limit reached', {
      status,
      retryAfterSeconds,
    });
  }
  return new ProviderError(
    error.kind === 'auth' ? 'permanent' : error.kind,
    'Meta request failed',
    {
      status,
      retryAfterSeconds,
    },
  );
}

export async function apiGet<Schema extends z.ZodType>(
  path: string,
  params: Record<string, string>,
  accessToken: string,
  schema: Schema,
): Promise<z.output<Schema>> {
  const url = new URL(`${GRAPH_URL}/${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  let response: Response;
  try {
    response = await providerFetch(url, { headers: { authorization: `Bearer ${accessToken}` } });
  } catch (error) {
    throw translateError(error);
  }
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
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const data = await apiGet(
      path,
      { ...params, limit: PAGE_SIZE, ...(after ? { after } : {}) },
      accessToken,
      schema,
    );
    pages.push(data);
    after = data.paging?.cursors?.after;
    // Only `next` tells whether there are more pages: the last one has a cursor too.
    if (!data.paging?.next || !after) break;
  }
  return pages;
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
