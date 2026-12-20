'use client';

import { CircleAlert } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

import { es } from '@/shared/lib/i18n/es';
import { Button } from '@/shared/ui/button';

/** "No pudimos cargar estas métricas." with a retry that reloads the server data (Brief §7). */
export function LoadError({ reset }: { reset?: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-card border border-danger bg-surface px-4 py-3 text-sm leading-5 text-text"
    >
      <CircleAlert aria-hidden className="size-4 shrink-0 text-danger" strokeWidth={1.5} />
      <p className="min-w-0 flex-1">{es.pages.dashboard.loadError}</p>
      <Button
        variant="secondary"
        size="sm"
        loading={pending}
        onClick={() =>
          startTransition(() => {
            router.refresh();
            reset?.();
          })
        }
      >
        {es.actions.retry}
      </Button>
    </div>
  );
}
