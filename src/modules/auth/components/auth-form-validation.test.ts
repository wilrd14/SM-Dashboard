import { describe, expect, it } from 'vitest';

import { es } from '@/shared/lib/i18n/es';

import {
  authErrorMessage,
  safeNextPath,
  validateAuthFields,
  validateEmail,
  validatePassword,
  withNext,
} from './auth-form-validation';

describe('validateEmail', () => {
  it('accepts a normal address and trims spaces', () => {
    expect(validateEmail('  ana@example.com ')).toBeUndefined();
  });

  it('asks for the email when empty', () => {
    expect(validateEmail('   ')).toBe(es.auth.errors.emailRequired);
  });

  it.each(['ana', 'ana@', 'ana@example', 'ana @example.com'])('rejects %s', (value) => {
    expect(validateEmail(value)).toBe(es.auth.errors.emailInvalid);
  });
});

describe('validatePassword', () => {
  it('requires at least 10 characters when registering', () => {
    expect(validatePassword('123456789', 'register')).toBe(es.auth.errors.passwordTooShort);
    expect(validatePassword('1234567890', 'register')).toBeUndefined();
  });

  it('does not reveal the length rule when logging in', () => {
    expect(validatePassword('short', 'login')).toBeUndefined();
  });

  it('asks for the password when empty', () => {
    expect(validatePassword('', 'login')).toBe(es.auth.errors.passwordRequired);
  });
});

describe('validateAuthFields', () => {
  it('returns one error per invalid field', () => {
    expect(validateAuthFields({ email: '', password: 'short' }, 'register')).toEqual({
      email: es.auth.errors.emailRequired,
      password: es.auth.errors.passwordTooShort,
    });
  });

  it('returns no errors for valid input', () => {
    expect(validateAuthFields({ email: 'a@b.co', password: '1234567890' }, 'register')).toEqual({});
  });
});

describe('safeNextPath', () => {
  it('keeps same-site paths with their query', () => {
    expect(safeNextPath('/accounts')).toBe('/accounts');
    expect(safeNextPath('/posts?page=2')).toBe('/posts?page=2');
    expect(safeNextPath(['/accounts', '/posts'])).toBe('/accounts');
  });

  it.each([undefined, '', 'accounts', 'https://evil.example', '//evil.example', '/\\evil.example'])(
    'drops %s',
    (value) => {
      expect(safeNextPath(value)).toBeUndefined();
    },
  );
});

describe('withNext', () => {
  it('keeps the next path when switching between login and register', () => {
    expect(withNext('/register', '/accounts?x=1')).toBe('/register?next=%2Faccounts%3Fx%3D1');
    expect(withNext('/login', undefined)).toBe('/login');
  });
});

describe('authErrorMessage', () => {
  it('puts a duplicate email under the email field', () => {
    expect(authErrorMessage({ code: 'USER_ALREADY_EXISTS', status: 422 }, 'register')).toEqual({
      target: 'email',
      message: 'Ese email ya tiene cuenta',
    });
    expect(
      authErrorMessage({ code: 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL' }, 'register').message,
    ).toBe('Ese email ya tiene cuenta');
  });

  it('shows the generic credentials message on a failed login', () => {
    expect(authErrorMessage({ code: 'INVALID_EMAIL_OR_PASSWORD', status: 401 }, 'login')).toEqual({
      target: 'form',
      message: 'Email o contraseña incorrectos.',
    });
  });

  it('falls back to the server notice for anything else', () => {
    expect(authErrorMessage({ status: 500 }, 'login')).toEqual({
      target: 'form',
      message: es.auth.errors.server,
    });
  });
});
