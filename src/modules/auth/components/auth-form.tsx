'use client';

import Link from 'next/link';

import { es } from '@/shared/lib/i18n/es';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';

import { withNext, type AuthMode } from './auth-form-validation';
import { useAuthForm } from './use-auth-form';

type AuthFormProps = {
  mode: AuthMode;
  next?: string;
  notice?: string;
};

const COPY = {
  login: {
    title: es.auth.login.title,
    submit: es.auth.login.submit,
    footer: es.auth.login.noAccount,
    footerLink: es.auth.login.toRegister,
    footerHref: '/register',
    passwordAutoComplete: 'current-password',
  },
  register: {
    title: es.auth.register.title,
    submit: es.auth.register.submit,
    footer: es.auth.register.hasAccount,
    footerLink: es.auth.register.toLogin,
    footerHref: '/login',
    passwordAutoComplete: 'new-password',
  },
} as const;

function FormAlert({ message, tone }: { message: string; tone: 'danger' | 'info' }) {
  return (
    <p
      role={tone === 'danger' ? 'alert' : 'status'}
      className={
        tone === 'danger'
          ? 'rounded-control border border-danger px-3 py-2 text-sm leading-5 text-danger'
          : 'rounded-control border border-border bg-surface-2 px-3 py-2 text-sm leading-5 text-text'
      }
    >
      {message}
    </p>
  );
}

function AuthFooter({ mode, next }: { mode: AuthMode; next?: string }) {
  const copy = COPY[mode];
  return (
    <p className="text-sm leading-5 text-text-muted">
      {copy.footer}{' '}
      <Link
        href={withNext(copy.footerHref, next)}
        className="font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        {copy.footerLink}
      </Link>
    </p>
  );
}

/** Email + password form used by `/login` and `/register` (Brief §12.1). */
export function AuthForm({ mode, next, notice }: AuthFormProps) {
  const copy = COPY[mode];
  const { formRef, errors, formError, showSummary, submitting, validateField, onSubmit } =
    useAuthForm(mode, next);
  const alert = formError ?? (showSummary ? es.auth.errors.summary : undefined);

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-medium leading-8 text-text">{copy.title}</h1>
      <form ref={formRef} noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        {alert ? <FormAlert message={alert} tone="danger" /> : null}
        {!alert && notice ? <FormAlert message={notice} tone="info" /> : null}
        <Input
          id="email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          label={es.auth.fields.email}
          error={errors.email}
          className="h-11 md:h-9"
          onBlur={(event) =>
            event.target.value && validateField('email', event.target.value, false)
          }
          onChange={(event) => validateField('email', event.target.value, true)}
        />
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete={copy.passwordAutoComplete}
          label={es.auth.fields.password}
          hint={mode === 'register' ? es.auth.fields.passwordHint : undefined}
          error={errors.password}
          className="h-11 md:h-9"
          onBlur={(event) =>
            event.target.value && validateField('password', event.target.value, false)
          }
          onChange={(event) => validateField('password', event.target.value, true)}
        />
        <Button type="submit" loading={submitting} className="h-11 w-full md:h-9">
          {copy.submit}
        </Button>
      </form>
      <AuthFooter mode={mode} next={next} />
    </div>
  );
}
