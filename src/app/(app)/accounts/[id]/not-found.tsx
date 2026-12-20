import { SearchX } from 'lucide-react';
import Link from 'next/link';

import { es } from '@/shared/lib/i18n/es';
import { buttonVariants } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';

export default function AccountDetailNotFound() {
  return (
    <section className="flex flex-col gap-6">
      <h1 className="text-2xl leading-8 font-medium text-text">{es.pages.accountDetail.title}</h1>
      <EmptyState
        icon={SearchX}
        title={es.pages.accountDetail.notFoundTitle}
        description={es.pages.accountDetail.notFoundDescription}
        action={
          <Link href="/accounts" className={buttonVariants({ variant: 'primary' })}>
            {es.pages.accountDetail.backToAccounts}
          </Link>
        }
      />
    </section>
  );
}
