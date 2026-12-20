'use client';

import { useEffect } from 'react';

import { es } from '@/shared/lib/i18n/es';

export default function PostsError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <section
      role="alert"
      className="flex flex-col items-start gap-3 rounded-card border border-border bg-surface p-6"
    >
      <p className="text-sm text-text">{es.pages.posts.error}</p>
      <button
        type="button"
        onClick={reset}
        className="min-h-11 rounded-control border border-border px-4 text-sm font-medium text-text focus-visible:outline-2 focus-visible:outline-focus"
      >
        {es.pages.posts.retry}
      </button>
    </section>
  );
}
