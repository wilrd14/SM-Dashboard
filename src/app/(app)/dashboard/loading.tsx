import { KpiStripSkeleton } from '@/shared/ui/kpi-strip/kpi-strip';
import { Skeleton } from '@/shared/ui/skeleton';

export default function DashboardLoading() {
  return (
    <section aria-busy="true" className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-36" />
      </div>
      <KpiStripSkeleton />
      <Skeleton className="h-96 w-full rounded-card" />
      <Skeleton className="h-64 w-full rounded-card" />
    </section>
  );
}
