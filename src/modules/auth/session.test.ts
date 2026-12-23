import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  checkAccessRequest: vi.fn(),
  ensureOwnerUser: vi.fn(),
  io: vi.fn(),
}));

vi.mock('next/cache', () => ({ io: mocks.io }));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('@/shared/config/env', () => ({
  getEnv: () => ({
    CF_ACCESS_TEAM_DOMAIN: 'https://sm-test.cloudflareaccess.com',
    CF_ACCESS_AUD: 'test-aud-tag',
    OWNER_EMAIL: 'owner@example.com',
  }),
}));
vi.mock('./access-gate', () => ({ checkAccessRequest: mocks.checkAccessRequest }));
vi.mock('./repository', () => ({ ensureOwnerUser: mocks.ensureOwnerUser }));

const { getSession } = await import('./session');

beforeEach(() => {
  vi.clearAllMocks();
  mocks.checkAccessRequest.mockResolvedValue({ ok: true, data: { email: 'owner@example.com' } });
  mocks.ensureOwnerUser.mockResolvedValue({ id: 'user-1' });
});

it('leaves the check out of a prerender, where io() never resolves', async () => {
  mocks.io.mockReturnValue(new Promise(() => undefined));
  void getSession();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(mocks.checkAccessRequest).not.toHaveBeenCalled();
});

it('checks every request', async () => {
  mocks.io.mockResolvedValue(undefined);
  expect(await getSession()).toEqual({ user: { id: 'user-1' } });
  mocks.checkAccessRequest.mockResolvedValue({ ok: false, error: { message: 'expired' } });
  expect(await getSession()).toBeNull();
  expect(mocks.checkAccessRequest).toHaveBeenCalledTimes(2);
});
