/** Expected application error codes from SYSTEM-ARCHITECTURE.md §8.1. */
export type ErrorCode =
  | 'VALIDATION'
  | 'UNAUTHORIZED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'PROVIDER_AUTH'
  | 'PROVIDER_TEMPORARY'
  | 'PROVIDER_PERMANENT'
  | 'INTERNAL';

/** Expected error payload. `message` is for logs; the UI maps `code` to Spanish copy. */
export type AppError = {
  code: ErrorCode;
  message: string;
  fields?: Record<string, string>;
};

const HTTP_STATUS: Record<ErrorCode, number> = {
  VALIDATION: 400,
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  PROVIDER_AUTH: 500,
  PROVIDER_TEMPORARY: 500,
  PROVIDER_PERMANENT: 500,
  INTERNAL: 500,
};

/** Maps an error code to the HTTP status used by route handlers. */
export function httpStatusFor(code: ErrorCode): number {
  return HTTP_STATUS[code];
}

/** Creates an application error. */
export function appError(
  code: ErrorCode,
  message: string,
  fields?: Record<string, string>,
): AppError {
  return fields ? { code, message, fields } : { code, message };
}
