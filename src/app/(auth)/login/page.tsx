import type { Metadata } from 'next';
import { Suspense } from 'react';

import { AuthForm } from '@/modules/auth/components/auth-form';
import { safeNextPath } from '@/modules/auth/components/auth-form-validation';
import { es } from '@/shared/lib/i18n/es';

export const metadata: Metadata = { title: es.auth.login.metaTitle };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function LoginWithNext({ searchParams }: { searchParams: SearchParams }) {
  const next = safeNextPath((await searchParams).next);
  // The proxy only adds `next` when a protected page was opened without a session.
  const notice = next ? es.auth.login.sessionExpired : undefined;
  return <AuthForm mode="login" next={next} notice={notice} />;
}

export default function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  // The plain form is the prerendered shell; the version that knows `?next=` streams in.
  return (
    <Suspense fallback={<AuthForm mode="login" />}>
      <LoginWithNext searchParams={searchParams} />
    </Suspense>
  );
}
