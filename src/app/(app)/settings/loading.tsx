import { Skeleton } from '@/shared/ui/skeleton';

export default function SettingsLoading() {
  return (
    <section aria-busy="true" className="flex max-w-2xl flex-col gap-6">
      <Skeleton className="h-8 w-32" />
      <Skeleton className="h-28 w-full rounded-card" />
      <Skeleton className="h-96 w-full rounded-card" />
    </section>
  );
}
