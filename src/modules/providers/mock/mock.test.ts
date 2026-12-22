import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { mockProvider } from './index';
import { getProvider, listProviders } from '../registry';

const tokens = { accessToken: 'mock-access-demo', scopes: ['metrics.read'] };

describe('mock provider', () => {
  it('redirects straight to the callback with a code', () => {
    const url = new URL(
      mockProvider.getAuthorizationUrl({
        state: 'abc',
        redirectUri: 'http://localhost:3000/api/connect/mock/callback',
        codeVerifier: 'verifier',
      }),
    );
    expect(url.searchParams.get('code')).toBe('mock-demo');
    expect(url.searchParams.get('state')).toBe('abc');
  });

  it('returns the same daily metrics for the same account and range', async () => {
    const first = await mockProvider.fetchDailyMetrics(
      tokens,
      'account-1',
      '2026-01-01',
      '2026-01-05',
    );
    const second = await mockProvider.fetchDailyMetrics(
      tokens,
      'account-1',
      '2026-01-01',
      '2026-01-05',
    );
    expect(first).toEqual(second);
    expect(first).toHaveLength(5);
  });

  it('returns the same posts for the same account', async () => {
    const since = new Date('2026-01-01T00:00:00Z');
    const first = await mockProvider.fetchRecentPosts(tokens, 'account-1', since);
    const second = await mockProvider.fetchRecentPosts(tokens, 'account-1', since);
    expect(first).toEqual(second);
  });

  it('fails sync according to the handle markers', async () => {
    await expect(
      mockProvider.fetchDailyMetrics(tokens, 'demo-fail', '2026-01-01', '2026-01-02'),
    ).rejects.toMatchObject({ kind: 'permanent' });
    await expect(
      mockProvider.fetchDailyMetrics(tokens, 'demo-fail-temp', '2026-01-01', '2026-01-02'),
    ).rejects.toMatchObject({ kind: 'temporary' });
    await expect(
      mockProvider.fetchDailyMetrics(tokens, 'demo-fail-auth', '2026-01-01', '2026-01-02'),
    ).rejects.toMatchObject({ kind: 'auth' });
  });

  it('exchanges a code for tokens and a profile', async () => {
    const [result] = await mockProvider.exchangeCode({
      code: 'mock-demo',
      redirectUri: 'http://localhost:3000/api/connect/mock/callback',
      codeVerifier: 'verifier',
    });
    expect(result?.profile.handle).toBe('demo');
    expect(result?.tokens.accessToken).toContain('mock-access');
  });
});

describe('provider registry', () => {
  // The registry reads the validated env; stub it so the test does not depend on the shell or CI.
  beforeAll(() => {
    vi.stubEnv(
      'DATABASE_URL',
      'postgresql://sm_dashboard:sm_dashboard@localhost:5432/sm_dashboard',
    );
    vi.stubEnv('APP_URL', 'http://localhost:3000');
    vi.stubEnv('BETTER_AUTH_SECRET', 'replace-with-at-least-32-random-characters');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=');
    vi.stubEnv('CRON_SECRET', 'replace-with-a-long-random-string');
    vi.stubEnv('ENABLE_MOCK_PROVIDER', 'true');
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it('includes mock when ENABLE_MOCK_PROVIDER is true', () => {
    expect(getProvider('mock')?.platform).toBe('mock');
    expect(listProviders().some((provider) => provider.platform === 'mock')).toBe(true);
    expect(getProvider('instagram')).toBeUndefined();
  });
});
