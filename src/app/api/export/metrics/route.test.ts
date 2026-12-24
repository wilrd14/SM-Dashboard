import { NextRequest } from 'next/server';
import { expect, it, vi } from 'vitest';

import { GET } from '@/app/api/export/metrics/route';
import { logger } from '@/shared/lib/logger';

const getMetricsExport = vi.hoisted(() => vi.fn());

vi.mock('@/modules/metrics/service', () => ({ getMetricsExport }));
vi.mock('@/modules/auth/session', () => ({
  requireUser: async () => ({ ok: true, data: { user: { id: 'user-1' } } }),
}));

it('answers 500 without logging the query parameters of the failed query', async () => {
  const log = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
  getMetricsExport.mockRejectedValue(new TypeError('Failed query: select 1\nparams: user-1'));

  const response = await GET(
    new NextRequest('http://localhost:3000/api/export/metrics?from=2026-03-01&to=2026-03-02'),
  );

  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({
    error: { code: 'INTERNAL', message: 'Metrics export failed' },
  });
  expect(log).toHaveBeenCalledExactlyOnceWith('Metrics export failed', { reason: 'TypeError' });
});
