import { ProviderError } from './types';

const TIMEOUT_MS = 15_000;
const MAX_ATTEMPTS = 3;
/** Longest Retry-After waited in place: accounts sync one by one, so a wait delays all the rest. */
const MAX_RETRY_AFTER_SECONDS = 10;

export type HttpOptions = {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
};

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Parses Retry-After as seconds or an HTTP date. Returns undefined when absent or invalid. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value) {
    return undefined;
  }
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return seconds;
  }
  const date = Date.parse(value);
  if (Number.isNaN(date)) {
    return undefined;
  }
  return Math.max(0, Math.ceil((date - now) / 1000));
}

/**
 * Seconds until `x-rate-limit-reset` (Unix time in seconds). A reset already past counts as
 * absent, so that the usual backoff applies: https://docs.x.com/x-api/fundamentals/rate-limits
 */
export function parseRateLimitReset(value: string | null, now = Date.now()): number | undefined {
  const seconds = Math.ceil(Number(value) - now / 1000);
  return seconds > 0 ? seconds : undefined;
}

function backoffMs(attempt: number, retryAfterSeconds?: number): number {
  if (retryAfterSeconds !== undefined) {
    return retryAfterSeconds * 1000;
  }
  return 250 * 2 ** (attempt - 1);
}

function kindForStatus(status: number): ProviderError['kind'] {
  if (status === 401 || status === 403) {
    return 'auth';
  }
  if (status === 429) {
    return 'rate_limited';
  }
  if (status >= 500) {
    return 'temporary';
  }
  return 'permanent';
}

// Text codes kept from an error body. Any other text is dropped, so add here the codes a new
// adapter needs to diagnose its failures.
const KNOWN_CODES = [
  // OAuth 2.0, https://www.rfc-editor.org/rfc/rfc6749#section-5.2 and rfc6750#section-3.1
  'invalid_request|invalid_client|invalid_grant|unauthorized_client|unsupported_grant_type',
  'invalid_scope|invalid_token|insufficient_scope',
  // Meta, https://developers.facebook.com/docs/graph-api/guides/error-handling
  'OAuthException',
  // Meta rate limits, including Business Use Case limits: https://developers.facebook.com/docs/graph-api/overview/rate-limiting
  '80001|80002',
  // Google, https://cloud.google.com/apis/design/errors#handling_errors
  'INVALID_ARGUMENT|FAILED_PRECONDITION|UNAUTHENTICATED|PERMISSION_DENIED|NOT_FOUND',
  'RESOURCE_EXHAUSTED|INTERNAL|UNAVAILABLE',
  // Google OAuth, https://developers.google.com/identity/protocols/oauth2/web-server
  'redirect_uri_mismatch|deleted_client',
  // Google, https://developers.google.com/youtube/v3/docs/core_errors
  'quotaExceeded|rateLimitExceeded|userRateLimitExceeded|dailyLimitExceeded',
  'concurrentLimitExceeded|limitExceeded|servingLimitExceeded|variableTermLimitExceeded',
  'dailyLimitExceededUnreg',
  'accessNotConfigured|insufficientPermissions|forbidden|authError',
  // YouTube, https://developers.google.com/youtube/v3/docs/errors
  'youtubeSignupRequired|playlistNotFound|channelClosed|channelSuspended',
  'authenticatedUserAccountClosed|authenticatedUserAccountSuspended',
  // Google ErrorInfo, https://github.com/googleapis/googleapis/blob/master/google/api/error_reason.proto
  'RATE_LIMIT_EXCEEDED|SERVICE_DISABLED|ACCESS_TOKEN_SCOPE_INSUFFICIENT',
  'CONSUMER_SUSPENDED|CONSUMER_INVALID|BILLING_DISABLED|GCP_SUSPENDED|USER_PROJECT_DENIED',
  // LinkedIn OAuth, https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow
  'invalid_redirect_uri|user_cancelled_login|user_cancelled_authorize',
  // LinkedIn OAuth, https://learn.microsoft.com/en-us/linkedin/shared/authentication/client-credentials-flow
  'invalid_client_id|access_denied',
  // LinkedIn, https://learn.microsoft.com/en-us/linkedin/marketing/error-responses
  'VERSION_MISSING|NONEXISTENT_VERSION|NO_PERMISSION_ON_ENTITY|NOT_FOUND|TIMEOUT|CONFLICT',
  'INTERNAL_ERROR|UNDER_MAINTENANCE',
  // LinkedIn Posts API, https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api
  'INVALID_URN_TYPE|INVALID_URN_ID|MISSING_FIELD|INVALID_VALUE_FOR_FIELD|FIELD_LENGTH_TOO_LONG',
  'INVALID_VALUE_BLANK_FIELD|EMPTY_ACCESS_TOKEN|ACCESS_DENIED|UNPROCESSABLE_ENTITY',
  'TOO_MANY_REQUESTS|INTERNAL_SERVER_ERROR|SERVICE_UNAVAILABLE',
  // LinkedIn Video Analytics, https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/video-analytics-api
  'INVALID_REQUEST|UNAUTHORIZED|FORBIDDEN',
  // TikTok OAuth, https://developers.tiktok.com/doc/oauth-user-access-token-management/
  'server_error|temporarily_unavailable',
  // TikTok Display API v2, https://developers.tiktok.com/doc/tiktok-api-v2-error-handling/
  'access_token_invalid|scope_not_authorized|scope_permission_missed|rate_limit_exceeded',
  'invalid_params|invalid_param|internal_error',
  // X problem types, https://docs.x.com/x-api/fundamentals/response-codes-and-errors and
  // https://api.x.com/2/openapi.json
  ...[
    'credits-depleted|spend-cap-reached|usage-capped|rate-limit-exceeded|too-many-requests',
    'missing-scopes|unsupported-authentication|client-forbidden|not-authorized-for-resource',
    'invalid-request|resource-not-found|user-suspended|user-deactivated|internal-error',
  ].map((types) => `https://api\\.x\\.com/2/problems/(?:${types})`),
].join('|');
const ERROR_CODES = new RegExp(
  `"(?:error|type|code|error_subcode|status|reason|serviceErrorCode)"\\s*:\\s*(?:"(?:${KNOWN_CODES})"|\\d{1,9}\\b)`,
  'g',
);

/** Status and error codes only: the rest of the body can repeat the token or a post's text. */
async function readErrorMessage(response: Response): Promise<string> {
  const status = `HTTP ${response.status}`;
  try {
    const codes = (await response.text()).match(ERROR_CODES) ?? [];
    return [status, ...codes.slice(0, 5).map((code) => code.replace(/["\s]/g, ''))].join(' ');
  } catch {
    return status;
  }
}

function isAbort(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: string }).name === 'AbortError'
  );
}

/**
 * fetch wrapper: 15 s timeout, up to 3 attempts on 429/5xx and network failures,
 * respects Retry-After (or `x-rate-limit-reset` on a 429), and converts failures into
 * ProviderError. A wait over 10 s is not made: it fails at once with `retryAfterSeconds`.
 */
export async function providerFetch(
  input: string | URL,
  init: RequestInit = {},
  options: HttpOptions = {},
): Promise<Response> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? defaultSleep;
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;

  let lastError: ProviderError | undefined;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetchImpl(input, { ...init, signal: controller.signal });
    } catch (error) {
      lastError = new ProviderError(
        'temporary',
        isAbort(error) ? 'Provider request timed out' : 'Provider request failed',
        { cause: error },
      );
      if (attempt === MAX_ATTEMPTS) {
        throw lastError;
      }
      await sleep(backoffMs(attempt));
      continue;
    } finally {
      clearTimeout(timer);
    }

    if (response.ok) {
      return response;
    }

    // X sends its reset header on every answer, so only a 429 makes it a wait.
    const retryAfter =
      parseRetryAfter(response.headers.get('retry-after')) ??
      (response.status === 429
        ? parseRateLimitReset(response.headers.get('x-rate-limit-reset'))
        : undefined);
    const retryable = response.status === 429 || response.status >= 500;
    const message = await readErrorMessage(response);
    lastError = new ProviderError(kindForStatus(response.status), message, {
      status: response.status,
      retryAfterSeconds: retryAfter,
    });

    const waitTooLong = retryAfter !== undefined && retryAfter > MAX_RETRY_AFTER_SECONDS;
    if (!retryable || waitTooLong || attempt === MAX_ATTEMPTS) {
      throw lastError;
    }
    await sleep(backoffMs(attempt, retryAfter));
  }

  throw lastError ?? new ProviderError('temporary', 'Provider request failed');
}
