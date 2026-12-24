import { beforeEach, describe, expect, it, vi } from 'vitest';

import { updatePreferencesAction } from '@/modules/settings/actions';

const { set, updatePreferences } = vi.hoisted(() => ({
  set: vi.fn(),
  updatePreferences: vi.fn(),
}));

vi.mock('next/headers', () => ({ cookies: async () => ({ set }) }));
vi.mock('@/modules/auth/session', () => ({
  requireUser: async () => ({ ok: true, data: { user: { id: 'user-1' } } }),
}));
vi.mock('@/modules/settings/service', () => ({ updatePreferences }));

describe('updatePreferencesAction theme cookie', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('keeps the theme for one year', async () => {
    updatePreferences.mockResolvedValue({ ok: true, data: { timezone: 'UTC', theme: 'dark' } });
    await updatePreferencesAction({ theme: 'dark' });
    expect(set).toHaveBeenCalledExactlyOnceWith('theme', 'dark', {
      httpOnly: false,
      sameSite: 'lax',
      path: '/',
      maxAge: 31_536_000,
    });
  });

  it('does not set the cookie when saving fails', async () => {
    updatePreferences.mockResolvedValue({ ok: false, error: { code: 'VALIDATION' } });
    await updatePreferencesAction({ theme: 'sepia' });
    expect(set).not.toHaveBeenCalled();
  });
});
