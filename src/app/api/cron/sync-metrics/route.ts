import { NextResponse } from 'next/server';

import { runScheduledSync } from '@/modules/metrics/sync-service';
import { getEnv } from '@/shared/config/env';
import { constantTimeEqual } from '@/shared/lib/constant-time';
import { appError, httpStatusFor } from '@/shared/lib/errors';
import { errorReason, logger } from '@/shared/lib/logger';

/**
 * Scheduled metrics sync (RF-04). Requires `Authorization: Bearer <CRON_SECRET>`, compared in
 * constant time. GET and POST behave the same so any scheduler can call it.
 */
async function handle(request: Request): Promise<NextResponse> {
  const authorization = request.headers.get('authorization') ?? '';
  if (!constantTimeEqual(authorization, `Bearer ${getEnv().CRON_SECRET}`)) {
    const error = appError('UNAUTHORIZED', 'Invalid cron secret');
    return NextResponse.json({ error }, { status: httpStatusFor(error.code) });
  }
  try {
    return NextResponse.json(await runScheduledSync());
  } catch (cause) {
    logger.error('Scheduled sync failed', { reason: errorReason(cause) });
    const error = appError('INTERNAL', 'Scheduled sync failed');
    return NextResponse.json({ error }, { status: httpStatusFor(error.code) });
  }
}

export const GET = handle;
export const POST = handle;
