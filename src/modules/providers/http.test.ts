import { describe, expect, it, vi } from 'vitest';

import { parseRateLimitReset, parseRetryAfter, providerFetch } from './http';
import { ProviderError } from './types';

function jsonResponse(status: number, body = 'error', headers?: HeadersInit): Response {
  return new Response(body, { status, headers });
}

describe('providerFetch', () => {
  it('returns a successful response', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, 'ok'));
    const response = await providerFetch('https://example.com', {}, { fetchImpl });
    expect(await response.text()).toBe('ok');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('retries 429 and honors Retry-After', async () => {
    const sleeps: number[] = [];
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(429, 'slow', { 'retry-after': '2' }))
      .mockResolvedValueOnce(jsonResponse(200, 'ok'));

    const response = await providerFetch(
      'https://example.com',
      {},
      {
        fetchImpl,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      },
    );

    expect(await response.text()).toBe('ok');
    expect(sleeps).toEqual([2000]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('waits a Retry-After of 10 s but fails at once on a longer one', async () => {
    const sleep = vi.fn(async () => undefined);
    const short = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(429, 'slow', { 'retry-after': '10' }))
      .mockResolvedValueOnce(jsonResponse(200, 'ok'));
    await providerFetch('https://example.com', {}, { fetchImpl: short, sleep });
    expect(sleep).toHaveBeenCalledWith(10_000);

    sleep.mockClear();
    const long = vi.fn(async () => jsonResponse(429, 'slow', { 'retry-after': '11' }));
    await expect(
      providerFetch('https://example.com', {}, { fetchImpl: long, sleep }),
    ).rejects.toMatchObject({ kind: 'rate_limited', retryAfterSeconds: 11 });
    expect(long).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('retries 503 up to 3 attempts and then throws temporary', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(503, 'unavailable'));
    const sleep = vi.fn(async () => undefined);

    await expect(
      providerFetch('https://example.com', {}, { fetchImpl, sleep }),
    ).rejects.toMatchObject({ kind: 'temporary', status: 503 });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('maps 401 to kind auth without retrying', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(401, 'nope'));
    await expect(providerFetch('https://example.com', {}, { fetchImpl })).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'auth',
      status: 401,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('keeps the error codes of the body but not its text', async () => {
    const body = JSON.stringify({
      error: {
        message: 'Malformed access token EAAB12secret on "my caption"',
        type: 'OAuthException',
        code: 190,
        reason: 'EAAB12secret',
      },
    });
    const fetchImpl = vi.fn(async () => jsonResponse(400, body));
    await expect(providerFetch('https://example.com', {}, { fetchImpl })).rejects.toMatchObject({
      kind: 'permanent',
      message: 'HTTP 400 type:OAuthException code:190',
    });
  });

  it('drops free words and tokens made only of letters under any code key', async () => {
    const keys = ['error', 'type', 'code', 'error_subcode', 'status', 'reason', 'serviceErrorCode'];
    const fetchImpl = vi.fn(async () =>
      jsonResponse(400, JSON.stringify(keys.map((key) => ({ [key]: 'SecretWord' })))),
    );
    await expect(providerFetch('https://example.com', {}, { fetchImpl })).rejects.toMatchObject({
      message: 'HTTP 400',
    });
  });

  it('keeps the known codes of each network', async () => {
    const body =
      '{"error": "invalid_grant", "status": "PERMISSION_DENIED", "code": 65600, "serviceErrorCode": 80002}';
    const fetchImpl = vi.fn(async () => jsonResponse(400, body));
    await expect(providerFetch('https://example.com', {}, { fetchImpl })).rejects.toMatchObject({
      message:
        'HTTP 400 error:invalid_grant status:PERMISSION_DENIED code:65600 serviceErrorCode:80002',
    });
  });

  it('keeps the reasons Google gives for a 403', async () => {
    const reasons = ['quotaExceeded', 'accessNotConfigured', 'SERVICE_DISABLED', 'my caption'];
    const body = JSON.stringify(reasons.map((reason) => ({ reason })));
    const fetchImpl = vi.fn(async () => jsonResponse(403, body));
    await expect(providerFetch('https://example.com', {}, { fetchImpl })).rejects.toMatchObject({
      message: 'HTTP 403 reason:quotaExceeded reason:accessNotConfigured reason:SERVICE_DISABLED',
    });
  });

  it('keeps the known codes of LinkedIn', async () => {
    const body = JSON.stringify({
      status: 426,
      code: 'NONEXISTENT_VERSION',
      message: 'Requested version fixture-access is not active',
    });
    const oauth = '{"error":"invalid_redirect_uri","error_description":"fixture-secret"}';
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(426, body))
      .mockResolvedValueOnce(jsonResponse(400, oauth))
      .mockResolvedValueOnce(jsonResponse(403, '{"code":"ACCESS_DENIED","message":"my caption"}'))
      .mockResolvedValueOnce(jsonResponse(401, '{"error":"invalid_client_id"}'));
    const messages: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      await providerFetch('https://example.com', {}, { fetchImpl }).catch((error: unknown) => {
        messages.push(error instanceof Error ? error.message : '');
      });
    }
    expect(messages).toEqual([
      'HTTP 426 status:426 code:NONEXISTENT_VERSION',
      'HTTP 400 error:invalid_redirect_uri',
      'HTTP 403 code:ACCESS_DENIED',
      'HTTP 401 error:invalid_client_id',
    ]);
  });

  it('keeps the error codes TikTok returns while dropping messages', async () => {
    const body = JSON.stringify({
      error: {
        code: 'access_token_invalid',
        message: 'Token act.secret123 is invalid',
        log_id: '20261222000000ABC',
      },
    });
    const fetchImpl = vi.fn(async () => jsonResponse(401, body));
    await expect(providerFetch('https://example.com', {}, { fetchImpl })).rejects.toMatchObject({
      kind: 'auth',
      message: 'HTTP 401 code:access_token_invalid',
    });
  });

  it('keeps TikTok OAuth and Display API limit/server codes', async () => {
    const body = JSON.stringify([
      { code: 'scope_not_authorized' },
      { code: 'rate_limit_exceeded' },
      { error: 'temporarily_unavailable' },
      { code: 'secret_free_word' },
    ]);
    const fetchImpl = vi.fn(async () => jsonResponse(400, body));
    await expect(providerFetch('https://example.com', {}, { fetchImpl })).rejects.toMatchObject({
      message:
        'HTTP 400 code:scope_not_authorized code:rate_limit_exceeded error:temporarily_unavailable',
    });
  });

  it('keeps the problem types of X but not other addresses', async () => {
    const body = JSON.stringify([
      { type: 'https://api.x.com/2/problems/credits-depleted', detail: 'fixture-access' },
      { type: 'https://api.x.com/2/problems/fixture-access' },
      { type: 'https://apiaxacom/2/problems/missing-scopes' },
    ]);
    const fetchImpl = vi.fn(async () => jsonResponse(402, body));
    await expect(providerFetch('https://example.com', {}, { fetchImpl })).rejects.toMatchObject({
      kind: 'permanent',
      message: 'HTTP 402 type:https://api.x.com/2/problems/credits-depleted',
    });
  });

  it('waits until x-rate-limit-reset on a 429 without Retry-After', async () => {
    const reset = String(Math.floor(Date.now() / 1000) + 600);
    const limited = vi.fn(async () => jsonResponse(429, 'slow', { 'x-rate-limit-reset': reset }));
    const error = await providerFetch('https://example.com', {}, { fetchImpl: limited }).catch(
      (reason: unknown) => reason,
    );
    expect(error).toMatchObject({ kind: 'rate_limited' });
    expect((error as ProviderError).retryAfterSeconds).toBeGreaterThan(590);
    expect(limited).toHaveBeenCalledTimes(1);
  });

  it('prefers Retry-After and ignores x-rate-limit-reset outside a 429', async () => {
    const reset = String(Math.floor(Date.now() / 1000) + 600);
    const sleep = vi.fn(async () => undefined);
    const headers = { 'x-rate-limit-reset': reset };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(429, 'slow', { ...headers, 'retry-after': '2' }))
      .mockResolvedValueOnce(jsonResponse(503, 'down', headers))
      .mockResolvedValueOnce(jsonResponse(200, 'ok'));
    await providerFetch('https://example.com', {}, { fetchImpl, sleep });
    expect(sleep.mock.calls).toEqual([[2000], [500]]);
  });

  it('parses x-rate-limit-reset, with a past or invalid one as absent', () => {
    const now = Date.parse('2026-01-01T00:00:00Z');
    expect(parseRateLimitReset(String(now / 1000 + 42), now)).toBe(42);
    expect(parseRateLimitReset(String(now / 1000 - 5), now)).toBeUndefined();
    expect(parseRateLimitReset('nope', now)).toBeUndefined();
    expect(parseRateLimitReset(null, now)).toBeUndefined();
  });

  it('maps a timeout to kind temporary', async () => {
    const fetchImpl = vi.fn((_input: string | URL | Request, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      });
    });

    await expect(
      providerFetch(
        'https://example.com',
        {},
        { fetchImpl, timeoutMs: 5, sleep: async () => undefined },
      ),
    ).rejects.toBeInstanceOf(ProviderError);

    try {
      await providerFetch(
        'https://example.com',
        {},
        { fetchImpl, timeoutMs: 5, sleep: async () => undefined },
      );
    } catch (error) {
      expect(error).toMatchObject({ kind: 'temporary', message: 'Provider request timed out' });
    }
    expect(fetchImpl).toHaveBeenCalledTimes(6);
  });

  it('parses Retry-After dates', () => {
    const now = Date.parse('2026-01-01T00:00:00Z');
    expect(parseRetryAfter('Wed, 01 Jan 2026 00:00:05 GMT', now)).toBe(5);
    expect(parseRetryAfter(null)).toBeUndefined();
    expect(parseRetryAfter('nope')).toBeUndefined();
  });
});
