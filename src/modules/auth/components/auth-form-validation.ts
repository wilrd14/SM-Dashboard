import { es } from '@/shared/lib/i18n/es';

export const MIN_PASSWORD_LENGTH = 10;

// Basic shape check only; the server stays the source of truth for email validity.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type AuthFields = { email: string; password: string };
export type AuthFieldErrors = Partial<Record<keyof AuthFields, string>>;
export type AuthMode = 'login' | 'register';

/** Returns the inline error for the email field, or undefined when it is valid. */
export function validateEmail(value: string): string | undefined {
  const email = value.trim();
  if (email.length === 0) {
    return es.auth.errors.emailRequired;
  }
  return EMAIL_PATTERN.test(email) ? undefined : es.auth.errors.emailInvalid;
}

/** Returns the inline error for the password field. Length only applies when registering. */
export function validatePassword(value: string, mode: AuthMode): string | undefined {
  if (value.length === 0) {
    return es.auth.errors.passwordRequired;
  }
  if (mode === 'register' && value.length < MIN_PASSWORD_LENGTH) {
    return es.auth.errors.passwordTooShort;
  }
  return undefined;
}

/** Validates every field and returns only the fields that have an error. */
export function validateAuthFields(fields: AuthFields, mode: AuthMode): AuthFieldErrors {
  const errors: AuthFieldErrors = {};
  const email = validateEmail(fields.email);
  const password = validatePassword(fields.password, mode);
  if (email) errors.email = email;
  if (password) errors.password = password;
  return errors;
}

/**
 * Keeps `?next=` on this site: only same-origin absolute paths are accepted,
 * so a crafted link cannot send the user to another domain after signing in.
 */
export function safeNextPath(value: string | string[] | undefined): string | undefined {
  const next = Array.isArray(value) ? value[0] : value;
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) {
    return undefined;
  }
  return next;
}

/** Builds a link to the other auth page that keeps the `next` path. */
export function withNext(path: '/login' | '/register', next: string | undefined): string {
  return next ? `${path}?next=${encodeURIComponent(next)}` : path;
}

export type AuthServerError = { target: 'email' | 'form'; message: string };

/**
 * Maps a Better Auth error to what the form shows: a duplicate email goes under the email
 * field; wrong credentials and anything unexpected go in the alert above the form.
 */
export function authErrorMessage(
  error: { code?: string; status?: number },
  mode: AuthMode,
): AuthServerError {
  const code = error.code ?? '';
  if (mode === 'register' && code.startsWith('USER_ALREADY_EXISTS')) {
    return { target: 'email', message: es.auth.errors.emailTaken };
  }
  if (mode === 'login' && (code === 'INVALID_EMAIL_OR_PASSWORD' || error.status === 401)) {
    return { target: 'form', message: es.auth.errors.invalidCredentials };
  }
  return { target: 'form', message: es.auth.errors.server };
}
