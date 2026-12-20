import type { Metadata } from 'next';
import { Suspense } from 'react';

import { AuthForm } from '@/modules/auth/components/auth-form';
import { safeNextPath } from '@/modules/auth/components/auth-form-validation';
import { es } from '@/shared/lib/i18n/es';

export const metadata: Metadata = { title: es.auth.register.metaTitle };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function RegisterWithNext({ searchParams }: { searchParams: SearchParams }) {
  const next = safeNextPath((await searchParams).next);
  return <AuthForm mode="register" next={next} />;
}

export default function RegisterPage({ searchParams }: { searchParams: SearchParams }) {
  // The plain form is the prerendered shell; the version that knows `?next=` streams in.
  return (
    <Suspense fallback={<AuthForm mode="register" />}>
      <RegisterWithNext searchParams={searchParams} />
    </Suspense>
  );
}
