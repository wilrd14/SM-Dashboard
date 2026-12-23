import { z } from 'zod';

import { NoAccountsError } from '../errors';
import { providerFetch } from '../http';
import { ProviderError } from '../types';

export const NO_CHANNEL = 'The Google account has no YouTube channel';

// `providerFetch` keeps known reasons in the message as `reason:<code>`. Meaning of each one:
// https://developers.google.com/youtube/v3/docs/core_errors
// https://github.com/googleapis/googleapis/blob/master/google/api/error_reason.proto
const LIMIT_REASON =
  /\breason:(quotaExceeded|[a-zA-Z]*[lL]imitExceeded(Unreg)?|RATE_LIMIT_EXCEEDED)\b/;
const PROJECT_REASON =
  /\breason:(accessNotConfigured|SERVICE_DISABLED|CONSUMER_SUSPENDED|CONSUMER_INVALID|BILLING_DISABLED|GCP_SUSPENDED|USER_PROJECT_DENIED)\b/;
const RECONNECT_REASON =
  /\breason:(insufficientPermissions|forbidden|ACCESS_TOKEN_SCOPE_INSUFFICIENT)\b/;

/**
 * Google answers 403 for quota, project problems and permissions: only the last needs the user.
 * `forbidden` can come with any of them, so it counts only when no other cause does.
 */
function kindOf403(message: string): ProviderError['kind'] {
  if (LIMIT_REASON.test(message)) {
    return 'rate_limited';
  }
  if (PROJECT_REASON.test(message)) {
    return 'permanent';
  }
  return RECONNECT_REASON.test(message) ? 'auth' : 'permanent';
}

function translateApiError(error: unknown): unknown {
  if (!(error instanceof ProviderError)) {
    return error;
  }
  const { message, status } = error;
  if (message.includes('reason:youtubeSignupRequired')) {
    return new NoAccountsError(NO_CHANNEL, { status, cause: error });
  }
  if (status === 403) {
    return new ProviderError(kindOf403(message), message, { status, cause: error });
  }
  return error;
}

/** Validates a JSON answer. The errors carry no cause because it could quote the body. */
export async function parseJson<Schema extends z.ZodType>(
  response: Response,
  schema: Schema,
): Promise<z.output<Schema>> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ProviderError('temporary', 'Unexpected response from Google');
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ProviderError('permanent', 'Unexpected response from Google');
  }
  return parsed.data;
}

/** Authorized GET to a YouTube API, with its errors mapped to the right `ProviderError` kind. */
export async function apiGet<Schema extends z.ZodType>(
  endpoint: string,
  params: Record<string, string>,
  accessToken: string,
  schema: Schema,
): Promise<z.output<Schema>> {
  const url = `${endpoint}?${new URLSearchParams(params)}`;
  let response: Response;
  try {
    response = await providerFetch(url, { headers: { authorization: `Bearer ${accessToken}` } });
  } catch (error) {
    throw translateApiError(error);
  }
  return parseJson(response, schema);
}
