import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { requireUser } from '@/modules/auth/session';
import { PLATFORMS } from '@/modules/metrics/schemas';
import { getMetricsExport } from '@/modules/metrics/service';
import { appError, httpStatusFor, type AppError } from '@/shared/lib/errors';
import { logger } from '@/shared/lib/logger';

import { metricsCsv } from './csv';

const MAX_DAYS = 366;
const DAY_MS = 24 * 60 * 60 * 1000;

// Day arithmetic compares `YYYY-MM-DD` as text, which breaks past year 9999 and never ends.
const daySchema = z.iso
  .date()
  .refine((day) => day >= '2000-01-01' && day <= '2099-12-31', { error: 'Date out of range' });

// Unlike the dashboard URL, bad values are rejected: a file with the wrong data looks valid.
const exportQuerySchema = z
  .object({
    from: daySchema,
    to: daySchema,
    platforms: z
      .string()
      .optional()
      .transform((value) => (value ? value.split(',') : []))
      .pipe(z.array(z.enum(PLATFORMS))),
  })
  .refine(({ from, to }) => from <= to, { path: ['to'], error: 'Must not be before from' })
  .refine(({ from, to }) => (Date.parse(to) - Date.parse(from)) / DAY_MS < MAX_DAYS, {
    path: ['to'],
    error: `Range must be at most ${MAX_DAYS} days`,
  });

// A repeated key stays an array, so the schema rejects it instead of keeping only the last value.
function readQuery(params: URLSearchParams): Record<string, string | string[]> {
  return Object.fromEntries(
    [...params].map(([key, value]) => {
      const values = params.getAll(key);
      return [key, values.length > 1 ? values : value];
    }),
  );
}

function errorResponse(error: AppError): NextResponse {
  return NextResponse.json({ error }, { status: httpStatusFor(error.code) });
}

/** Downloads the metrics of the range and networks as CSV, one row per account and day (RF-12). */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const session = await requireUser({ mode: 'action' });
  if (!session.ok) return errorResponse(session.error);

  const query = exportQuerySchema.safeParse(readQuery(request.nextUrl.searchParams));
  if (!query.success) {
    const fields = Object.fromEntries(
      query.error.issues.map((issue) => [String(issue.path[0]), issue.message]),
    );
    return errorResponse(appError('VALIDATION', 'Invalid export query', fields));
  }

  const { platforms, ...range } = query.data;
  try {
    const rows = await getMetricsExport(session.data.user.id, range, platforms);
    return new NextResponse(metricsCsv(rows), {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="sm-dashboard-metricas-${range.from}-${range.to}.csv"`,
        'cache-control': 'private, no-store',
      },
    });
  } catch (cause) {
    // The message of a failed query includes its parameters (RNF-08).
    logger.error('Metrics export failed', { reason: (cause as Error).name });
    return errorResponse(appError('INTERNAL', 'Metrics export failed'));
  }
}
