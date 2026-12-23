import { describe, expect, it, vi } from 'vitest';

import { triggerScheduledSync } from './cron-trigger';

const env = { APP_URL: 'https://panel.example.com', CRON_SECRET: 'cron-secret' };

describe('triggerScheduledSync', () => {
  it('calls the cron endpoint of the app with its secret', async () => {
    const fetchApp = vi.fn<(request: Request) => Promise<Response>>(async () =>
      Response.json({ failed: 0 }),
    );

    await triggerScheduledSync(fetchApp, env);

    const request = fetchApp.mock.calls[0]?.[0];
    expect(request?.method).toBe('POST');
    expect(request?.url).toBe('https://panel.example.com/api/cron/sync-metrics');
    expect(request?.headers.get('authorization')).toBe('Bearer cron-secret');
  });

  it('logs an error, without failing, when some accounts could not be synced', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await triggerScheduledSync(async () => Response.json({ failed: 2 }), env);

    expect(log).toHaveBeenCalledWith('Scheduled sync finished with 2 failed accounts');
  });

  it.each([401, 500])('fails when the endpoint answers %i', async (status) => {
    const fetchApp = async () => Response.json({ error: { code: 'X' } }, { status });

    await expect(triggerScheduledSync(fetchApp, env)).rejects.toThrow(`answered ${status}`);
  });
});
