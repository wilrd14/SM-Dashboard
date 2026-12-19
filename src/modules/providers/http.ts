import { ProviderError } from './types';

const TIMEOUT_MS = 15_000;
const MAX_ATTEMPTS = 3;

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

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const text = await response.text();
    return text.slice(0, 200) || response.statusText || `HTTP ${response.status}`;
  } catch {
    return response.statusText || `HTTP ${response.status}`;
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
 * respects Retry-After, and converts failures into ProviderError.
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

    const retryAfter = parseRetryAfter(response.headers.get('retry-after'));
    const retryable = response.status === 429 || response.status >= 500;
    const message = await readErrorMessage(response);
    lastError = new ProviderError(kindForStatus(response.status), message, {
      status: response.status,
      retryAfterSeconds: retryAfter,
    });

    if (!retryable || attempt === MAX_ATTEMPTS) {
      throw lastError;
    }
    await sleep(backoffMs(attempt, retryAfter));
  }

  throw lastError ?? new ProviderError('temporary', 'Provider request failed');
}
