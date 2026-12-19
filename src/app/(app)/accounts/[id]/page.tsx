import { Suspense } from 'react';

import { es } from '@/shared/lib/i18n/es';
import { Skeleton } from '@/shared/ui/skeleton';

async function AccountDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  return (
    <section className="flex flex-col gap-2">
      <h1 className="text-2xl font-medium leading-8 text-text">{es.pages.accountDetail.title}</h1>
      <p className="font-mono text-sm leading-5 text-text-muted">{id}</p>
      <p className="text-sm leading-5 text-text-muted">{es.pages.accountDetail.placeholder}</p>
    </section>
  );
}

export default function AccountDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton className="h-24 w-full" />}>
      <AccountDetail params={params} />
    </Suspense>
  );
}
