import type { AppError } from '@/shared/lib/errors';

/** Uniform success or failure returned by server actions and services. */
export type Result<T> = { ok: true; data: T } | { ok: false; error: AppError };

/** Builds a successful result. */
export function ok<T>(data: T): Result<T> {
  return { ok: true, data };
}

/** Builds a failed result. */
export function err<T = never>(error: AppError): Result<T> {
  return { ok: false, error };
}
