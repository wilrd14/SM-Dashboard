import { SearchX } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';

import AppLayout from '@/app/(app)/layout';
import { es } from '@/shared/lib/i18n/es';
import { buttonVariants } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';

const copy = es.pages.notFound;

export const metadata: Metadata = { title: copy.title };

/** Unknown addresses. The layout checks the session itself, so without one it shows no data. */
export default function NotFound() {
  return (
    <AppLayout>
      <section className="flex flex-col gap-6">
        <h1 className="text-2xl leading-8 font-medium text-text">{copy.title}</h1>
        <EmptyState
          icon={SearchX}
          title={copy.heading}
          description={copy.description}
          action={
            <Link href="/dashboard" className={buttonVariants({ variant: 'primary' })}>
              {copy.action}
            </Link>
          }
        />
      </section>
    </AppLayout>
  );
}
