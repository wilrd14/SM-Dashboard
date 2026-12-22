import { describe, expect, it, vi } from 'vitest';

import { facebookProvider, instagramProvider } from '.';
import { callsTo, failure, reply, setupFakeMeta, TOKENS } from './test-helpers';

vi.mock('@/shared/config/env', async () => {
  const { env } = await import('./test-helpers');
  return { getEnv: () => env.current };
});

function readInsights() {
  return instagramProvider.fetchDailyMetrics(TOKENS, 'ig-1', '2026-03-19', '2026-03-20');
}

function requestToken() {
  return facebookProvider.exchangeCode({
    code: 'fixture-code',
    redirectUri: 'https://app.test/callback',
    codeVerifier: 'ignored',
  });
}

setupFakeMeta();

describe.each([
  { request: 'apiGet', route: '/insights', run: readInsights },
  { request: 'requestToken', route: 'oauth/access_token', run: requestToken },
])('Meta errors in $request', ({ route, run }) => {
  it.each([
    [400, 102, 'auth'],
    [400, 190, 'auth'],
    [403, 190, 'auth'],
    [400, 4, 'rate_limited'],
    [403, 4, 'rate_limited'],
    [400, 17, 'rate_limited'],
    [400, 32, 'rate_limited'],
    [400, 341, 'rate_limited'],
    [400, 613, 'rate_limited'],
    [400, 80001, 'rate_limited'],
    [400, 80002, 'rate_limited'],
    [400, 1, 'temporary'],
    [400, 2, 'temporary'],
    [403, 2, 'temporary'],
    [400, 368, 'temporary'],
    [400, 10, 'permanent'],
    [403, 10, 'permanent'],
    [400, 200, 'permanent'],
    [403, 299, 'permanent'],
    [401, 101, 'permanent'],
    [400, 100, 'permanent'],
  ] as const)('maps HTTP %i with code %i to %s', async (status, code, kind) => {
    const message = `private text ${TOKENS.accessToken} https://graph.facebook.com/private`;
    // The subcode must not be taken for the code.
    const body = { error: { message, type: 'OAuthException', error_subcode: 190, code } };
    reply(route, { status, body });
    const error = await failure(run());
    expect(error).toMatchObject({ kind, status });
    expect(error.message).toBe(`HTTP ${status} type:OAuthException error_subcode:190 code:${code}`);
    expect(error.cause).toBeUndefined();
    expect(callsTo(route)).toHaveLength(1);
  });
});

it('does not expose the URL of a token request that never got an answer', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', async (url: URL) => {
    throw new TypeError(`Failed to fetch ${url.href}`);
  });
  const [error] = await Promise.all([failure(requestToken()), vi.runAllTimersAsync()]).finally(() =>
    vi.useRealTimers(),
  );
  expect(error).toMatchObject({ kind: 'temporary', message: 'Provider request failed' });
  expect(error.cause).toBeUndefined();
});

describe('Meta answers that cannot be read', () => {
  it('classifies non-JSON and malformed successful responses without including their content', async () => {
    reply('/insights', { body: 'private-token <html>' });
    const error = await failure(
      instagramProvider.fetchDailyMetrics(
        { accessToken: 'fixture-page-1', scopes: [] },
        'ig-1',
        '2026-03-19',
        '2026-03-20',
      ),
    );
    expect(error.kind).toBe('temporary');
    expect(error.message).toBe('Unexpected response from Meta');
    expect(error.cause).toBeUndefined();
    reply('/insights', { body: { data: [{ name: 5 }] } });
    const malformed = await failure(
      instagramProvider.fetchDailyMetrics(
        { accessToken: 'fixture-page-1', scopes: [] },
        'ig-1',
        '2026-03-19',
        '2026-03-20',
      ),
    );
    expect(malformed).toMatchObject({
      kind: 'permanent',
      message: 'Unexpected response from Meta',
    });
  });
});
