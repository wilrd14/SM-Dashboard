import { describe, expect, it } from 'vitest';

import { appError, httpStatusFor } from '@/shared/lib/errors';
import { err, ok } from '@/shared/lib/result';

describe('result', () => {
  it('wraps success and failure', () => {
    expect(ok(3)).toEqual({ ok: true, data: 3 });
    expect(err(appError('NOT_FOUND', 'missing'))).toEqual({
      ok: false,
      error: { code: 'NOT_FOUND', message: 'missing' },
    });
  });

  it('keeps field errors', () => {
    expect(appError('VALIDATION', 'invalid', { email: 'required' }).fields).toEqual({
      email: 'required',
    });
  });
});

describe('httpStatusFor', () => {
  it('maps known codes and falls back to 500', () => {
    expect(httpStatusFor('VALIDATION')).toBe(400);
    expect(httpStatusFor('UNAUTHORIZED')).toBe(401);
    expect(httpStatusFor('NOT_FOUND')).toBe(404);
    expect(httpStatusFor('CONFLICT')).toBe(409);
    expect(httpStatusFor('RATE_LIMITED')).toBe(429);
    expect(httpStatusFor('PROVIDER_AUTH')).toBe(500);
    expect(httpStatusFor('PROVIDER_TEMPORARY')).toBe(500);
    expect(httpStatusFor('PROVIDER_PERMANENT')).toBe(500);
    expect(httpStatusFor('INTERNAL')).toBe(500);
  });
});
