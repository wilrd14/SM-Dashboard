import { NextRequest } from 'next/server';
import { expect, it, vi } from 'vitest';

// What `response.json()` throws on malformed Access certificates: the message quotes the body.
vi.mock('@/modules/auth/access-gate', () => ({
  checkAccessRequest: async () => JSON.parse('CANARY-4be1') as unknown,
}));

process.env.DATABASE_URL ??= 'postgresql://sm_dashboard:sm_dashboard@localhost:5432/sm_dashboard';
process.env.APP_URL ??= 'http://localhost:3000';
process.env.TOKEN_ENCRYPTION_KEY ??= 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
process.env.CRON_SECRET ??= 'replace-with-a-long-random-string';
process.env.AUTH_MODE = 'local';

const { proxy } = await import('./proxy');

it('answers 401 and logs the name of the error, without its message, if the check fails', async () => {
  const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  const response = await proxy(new NextRequest('http://localhost/dashboard'));
  const logs = write.mock.calls.map(([chunk]) => String(chunk)).join('');
  write.mockRestore();

  expect(response.status).toBe(401);
  expect(logs).toContain('"msg":"Access check failed","reason":"SyntaxError"');
  expect(logs).not.toContain('CANARY');
});
