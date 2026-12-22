import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function loadRegistry(credentials: string) {
  vi.stubEnv('DATABASE_URL', 'postgresql://localhost:5432/unused');
  vi.stubEnv('APP_URL', 'http://localhost:3000');
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', Buffer.alloc(32).toString('base64'));
  vi.stubEnv('CRON_SECRET', 'fixture-secret');
  vi.stubEnv('ENABLE_MOCK_PROVIDER', 'false');
  vi.stubEnv('GOOGLE_CLIENT_ID', credentials);
  vi.stubEnv('GOOGLE_CLIENT_SECRET', credentials);
  return import('./registry');
}

describe('registry', () => {
  it.each([
    ['', false],
    ['fixture-credential', true],
  ])('lists YouTube with credentials "%s" as configured=%s', async (credentials, configured) => {
    const { getProvider, listProviders } = await loadRegistry(credentials);
    expect(listProviders().map((provider) => provider.platform)).toContain('youtube');
    expect(getProvider('youtube')?.isConfigured()).toBe(configured);
    expect(getProvider('mock')).toBeUndefined();
  });
});
