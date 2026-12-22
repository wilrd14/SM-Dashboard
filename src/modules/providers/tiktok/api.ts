import { z } from 'zod';

import { providerFetch } from '../http';
import { ProviderError, type ProviderErrorKind } from '../types';
import { displayEnvelopeSchema } from './schemas';

const UNEXPECTED_RESPONSE = 'Unexpected response from TikTok';

// Closed sets matching KNOWN_CODES in ../http.ts. Any code outside them is dropped.
// https://developers.tiktok.com/doc/tiktok-api-v2-error-handling/
// https://developers.tiktok.com/doc/oauth-user-access-token-management/
const AUTH_CODES = new Set([
  'access_token_invalid',
  'scope_not_authorized',
  'invalid_token',
  'insufficient_scope',
]);
const RATE_LIMIT_CODES = new Set(['rate_limit_exceeded']);
const TEMPORARY_CODES = new Set(['internal_error', 'server_error', 'temporarily_unavailable']);
const PERMANENT_CODES = new Set([
  'invalid_params',
  'invalid_param',
  'scope_permission_missed',
  'invalid_client',
  'invalid_request',
  'invalid_scope',
  'unauthorized_client',
  'unsupported_grant_type',
  'access_denied',
]);

export const OAUTH_KNOWN_CODES = new Set([
  'invalid_grant',
  ...AUTH_CODES,
  ...RATE_LIMIT_CODES,
  ...TEMPORARY_CODES,
  ...PERMANENT_CODES,
]);

export function kindForOAuthCode(code: string): ProviderErrorKind {
  if (code === 'invalid_grant') {
    return 'auth';
  }
  if (RATE_LIMIT_CODES.has(code)) {
    return 'rate_limited';
  }
  if (TEMPORARY_CODES.has(code)) {
    return 'temporary';
  }
  // App config errors (invalid_client, invalid_request, etc.) cannot be fixed by reconnecting.
  return 'permanent';
}

function kindForDisplayCode(code: string): ProviderErrorKind {
  if (AUTH_CODES.has(code)) {
    return 'auth';
  }
  if (RATE_LIMIT_CODES.has(code)) {
    return 'rate_limited';
  }
  if (TEMPORARY_CODES.has(code)) {
    return 'temporary';
  }
  return 'permanent';
}

function extractKnownCode(message: string): string | undefined {
  const match = /\b(?:code|error):([a-z_]+)\b/.exec(message);
  return match?.[1];
}

function translateDisplayError(error: unknown): unknown {
  if (!(error instanceof ProviderError)) {
    return error;
  }
  const code = extractKnownCode(error.message);
  const isKnown =
    code !== undefined &&
    (AUTH_CODES.has(code) ||
      RATE_LIMIT_CODES.has(code) ||
      TEMPORARY_CODES.has(code) ||
      PERMANENT_CODES.has(code));
  if (!isKnown && error.status !== 403) {
    return error;
  }
  // A 403 without a TikTok code comes from a proxy or firewall: reconnecting does not fix it.
  const kind = isKnown ? kindForDisplayCode(code) : 'permanent';
  return new ProviderError(kind, error.message, {
    status: error.status,
    retryAfterSeconds: error.retryAfterSeconds,
  });
}

/** Reads JSON safely without attaching a cause that could quote the response body. */
export async function parseJsonBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new ProviderError('temporary', UNEXPECTED_RESPONSE);
  }
}

export function validateSchema<Schema extends z.ZodType>(
  body: unknown,
  schema: Schema,
): z.output<Schema> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ProviderError('permanent', UNEXPECTED_RESPONSE);
  }
  return parsed.data;
}

/** TikTok sometimes answers HTTP 200 with a non-`ok` error code inside the JSON body. */
function throwIfDisplayBodyError(body: unknown, status: number): void {
  const envelope = displayEnvelopeSchema.safeParse(body);
  if (!envelope.success || envelope.data.error.code === 'ok') {
    return;
  }
  const rawCode = envelope.data.error.code;
  const known =
    AUTH_CODES.has(rawCode) ||
    RATE_LIMIT_CODES.has(rawCode) ||
    TEMPORARY_CODES.has(rawCode) ||
    PERMANENT_CODES.has(rawCode);
  const message = known ? `HTTP ${status} code:${rawCode}` : `HTTP ${status}`;
  throw new ProviderError(known ? kindForDisplayCode(rawCode) : 'permanent', message, { status });
}

/** Authorized Display API request with body-level error checks and safe error mapping. */
export async function displayRequest<Schema extends z.ZodType>(
  url: string,
  accessToken: string,
  init: { method: 'GET' | 'POST'; body?: string },
  schema: Schema,
): Promise<z.output<Schema>> {
  const headers: Record<string, string> = { authorization: `Bearer ${accessToken}` };
  if (init.body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  let response: Response;
  try {
    response = await providerFetch(url, { method: init.method, headers, body: init.body });
  } catch (error) {
    throw translateDisplayError(error);
  }
  const body = await parseJsonBody(response);
  throwIfDisplayBodyError(body, response.status);
  return validateSchema(body, schema);
}
