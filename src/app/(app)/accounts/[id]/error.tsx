'use client';

import { LoadError } from '@/modules/metrics/components/load-error';
import { es } from '@/shared/lib/i18n/es';

export default function AccountDetailError({ reset }: { error: Error; reset: () => void }) {
  return (
    <section className="flex flex-col gap-6">
      <h1 className="text-2xl leading-8 font-medium text-text">{es.pages.accountDetail.title}</h1>
      <LoadError reset={reset} />
    </section>
  );
}
