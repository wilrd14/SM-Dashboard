'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';

import { authClient } from '@/modules/auth/client';
import { es } from '@/shared/lib/i18n/es';

import {
  authErrorMessage,
  validateAuthFields,
  validateEmail,
  validatePassword,
  type AuthFieldErrors,
  type AuthFields,
  type AuthMode,
  type AuthServerError,
} from './auth-form-validation';

/** Browser time zone sent on registration; the server falls back to UTC if it is not IANA. */
function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

// Better Auth requires a name, but the Brief's register form only asks for email and password.
function nameFromEmail(email: string): string {
  return email.split('@')[0] || email;
}

async function sendCredentials(
  mode: AuthMode,
  fields: AuthFields,
): Promise<AuthServerError | null> {
  const email = fields.email.trim();
  // `timezone` is a server-side additional field (T-005) that the client types do not list,
  // so the body is built first and passed as a value.
  const signUpBody = {
    name: nameFromEmail(email),
    email,
    password: fields.password,
    timezone: browserTimeZone(),
  };
  try {
    const { error } =
      mode === 'login'
        ? await authClient.signIn.email({ email, password: fields.password })
        : await authClient.signUp.email(signUpBody);
    return error ? authErrorMessage(error, mode) : null;
  } catch {
    // The request never reached the server (offline or network failure). The server logger is
    // not available in the browser, so the form shows the generic server notice instead.
    return { target: 'form', message: es.auth.errors.server };
  }
}

function readFields(form: HTMLFormElement): AuthFields {
  const data = new FormData(form);
  return { email: String(data.get('email') ?? ''), password: String(data.get('password') ?? '') };
}

function focusField(form: HTMLFormElement | null, name: keyof AuthFields) {
  form?.querySelector<HTMLInputElement>(`[name="${name}"]`)?.focus();
}

/** Per-field errors with inline re-validation once a field has shown an error. */
function useFieldErrors(mode: AuthMode) {
  const [errors, setErrors] = useState<AuthFieldErrors>({});

  function validateField(name: keyof AuthFields, value: string, onlyIfShown: boolean) {
    if (onlyIfShown && !errors[name]) return;
    const message = name === 'email' ? validateEmail(value) : validatePassword(value, mode);
    setErrors((current) => ({ ...current, [name]: message }));
  }

  return { errors, setErrors, validateField };
}

/** State and handlers shared by the login and register forms. */
export function useAuthForm(mode: AuthMode, next: string | undefined) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const { errors, setErrors, validateField } = useFieldErrors(mode);
  const [formError, setFormError] = useState<string | undefined>();
  const [showSummary, setShowSummary] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  function showServerError(serverError: AuthServerError) {
    if (serverError.target === 'email') {
      setErrors({ email: serverError.message });
      focusField(formRef.current, 'email');
    } else {
      setFormError(serverError.message);
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = readFields(event.currentTarget);
    const fieldErrors = validateAuthFields(fields, mode);
    const invalid = Object.keys(fieldErrors) as (keyof AuthFields)[];
    setErrors(fieldErrors);
    setFormError(undefined);
    setShowSummary(invalid.length > 1);
    if (invalid[0]) {
      focusField(formRef.current, invalid[0]);
      return;
    }

    setSubmitting(true);
    const serverError = await sendCredentials(mode, fields);
    if (!serverError) {
      router.replace(next ?? '/dashboard');
      router.refresh();
      return;
    }
    setSubmitting(false);
    showServerError(serverError);
  }

  return { formRef, errors, formError, showSummary, submitting, validateField, onSubmit };
}
