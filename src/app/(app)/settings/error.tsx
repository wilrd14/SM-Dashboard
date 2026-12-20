'use client';

import { CircleAlert } from 'lucide-react';

import { es } from '@/shared/lib/i18n/es';
import { Button } from '@/shared/ui/button';

export default function SettingsError({ reset }: { error: Error; reset: () => void }) {
  return (
    <section className="flex max-w-2xl flex-col gap-6">
      <h1 className="text-2xl leading-8 font-medium text-text">{es.pages.settings.title}</h1>
      <div
        role="alert"
        className="flex flex-wrap items-center gap-3 rounded-card border border-danger bg-surface px-4 py-3 text-sm leading-5 text-text"
      >
        <CircleAlert aria-hidden className="size-4 shrink-0 text-danger" strokeWidth={1.5} />
        <p className="min-w-0 flex-1">{es.pages.settings.loadError}</p>
        <Button variant="secondary" size="sm" onClick={reset}>
          {es.actions.retry}
        </Button>
      </div>
    </section>
  );
}
