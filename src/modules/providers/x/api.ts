import type { z } from 'zod';

import { providerFetch } from '../http';
import { ProviderError } from '../types';

/** Validates a JSON answer. The errors carry no cause because it could quote the body. */
export async function parseJson<Schema extends z.ZodType>(
  response: Response,
  schema: Schema,
): Promise<z.output<Schema>> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ProviderError('temporary', 'Unexpected response from X');
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ProviderError('permanent', 'Unexpected response from X');
  }
  return parsed.data;
}

/** Authorized GET to the X API v2. */
export async function apiGet<Schema extends z.ZodType>(
  url: string,
  params: Record<string, string>,
  accessToken: string,
  schema: Schema,
): Promise<z.output<Schema>> {
  let response: Response;
  try {
    response = await providerFetch(`${url}?${new URLSearchParams(params)}`, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
  } catch (error) {
    // Of the 403 answers, reconnecting only fixes a missing scope; the rest depend on the app or
    // the account: https://docs.x.com/x-api/fundamentals/response-codes-and-errors
    if (
      error instanceof ProviderError &&
      error.status === 403 &&
      !error.message.includes('/problems/missing-scopes')
    ) {
      throw new ProviderError('permanent', error.message, { status: 403 });
    }
    throw error;
  }
  return parseJson(response, schema);
}
