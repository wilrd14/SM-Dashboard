'use client';

import { CircleAlert } from 'lucide-react';

import { es } from '@/shared/lib/i18n/es';
import { Button } from '@/shared/ui/button';

type AccountsErrorProps = {
  error: Error & { digest?: string };
  reset: () => void;
};

export default function AccountsError({ reset }: AccountsErrorProps) {
  return (
    <section className="flex flex-col items-center gap-3 rounded-card border border-border bg-surface px-6 py-12 text-center">
      <CircleAlert aria-hidden className="size-8 text-danger" strokeWidth={1.5} />
      <h1 className="text-lg font-medium leading-7 text-text">{es.accounts.error.title}</h1>
      <p className="max-w-md text-sm leading-5 text-text-muted">{es.accounts.error.description}</p>
      <Button type="button" variant="secondary" onClick={reset} className="min-h-11 md:min-h-9">
        {es.actions.retry}
      </Button>
    </section>
  );
}
