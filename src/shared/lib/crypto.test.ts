import { beforeAll, describe, expect, it, vi } from 'vitest';

import { decryptSecret, encryptSecret } from '@/shared/lib/crypto';

beforeAll(() => {
  process.env.DATABASE_URL ??= 'postgresql://sm_dashboard:sm_dashboard@localhost:5432/sm_dashboard';
  process.env.APP_URL ??= 'http://localhost:3000';
  process.env.BETTER_AUTH_SECRET ??= 'replace-with-at-least-32-random-characters';
  process.env.TOKEN_ENCRYPTION_KEY ??= 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
  process.env.CRON_SECRET ??= 'replace-with-a-long-random-string';
});

describe('secret encryption', () => {
  it('decrypts back to the original value', () => {
    const encrypted = encryptSecret('social-token');
    expect(encrypted.startsWith('v1:')).toBe(true);
    expect(decryptSecret(encrypted)).toBe('social-token');
  });

  it('produces different ciphertexts for the same value', () => {
    expect(encryptSecret('same')).not.toBe(encryptSecret('same'));
  });

  it('throws when the ciphertext is tampered with', () => {
    const encrypted = encryptSecret('social-token');
    const parts = encrypted.split(':');
    const cipher = parts[3] ?? '';
    parts[3] = `${cipher.slice(0, -1)}${cipher.endsWith('A') ? 'B' : 'A'}`;
    expect(() => decryptSecret(parts.join(':'))).toThrow();
  });

  it('rejects an unknown format', () => {
    expect(() => decryptSecret('v2:a:b:c')).toThrow(/Invalid encrypted payload/);
  });
});

describe('encrypted payload shape', () => {
  it('rejects an iv or tag with the wrong length', () => {
    expect(() => decryptSecret('v1:AA:AA:AA')).toThrow(/Invalid encrypted payload/);
  });

  it('rejects a key that is not 32 bytes', async () => {
    vi.resetModules();
    vi.doMock('@/shared/config/env', () => ({
      getEnv: () => ({ TOKEN_ENCRYPTION_KEY: Buffer.from('short').toString('base64') }),
    }));
    const { encryptSecret: encryptWithBadKey } = await import('@/shared/lib/crypto');
    expect(() => encryptWithBadKey('x')).toThrow(/32 bytes/);
    vi.doUnmock('@/shared/config/env');
    vi.resetModules();
  });
});
