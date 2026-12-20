import { Skeleton } from '@/shared/ui/skeleton';

/** Skeletons shaped like the account detail: header, range, three charts and five posts. */
export function AccountDetailSkeleton() {
  return (
    <section aria-busy="true" className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Skeleton className="h-5 w-32" />
        <div className="flex items-center gap-4">
          <Skeleton className="size-12 rounded-avatar" />
          <div className="flex flex-col gap-2">
            <Skeleton className="h-8 w-48" />
            <Skeleton className="h-4 w-36" />
          </div>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-9 w-44" />
      </div>
      <Skeleton className="h-96 w-full rounded-card" />
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
        <Skeleton className="h-96 w-full rounded-card" />
        <Skeleton className="h-96 w-full rounded-card" />
      </div>
      <div className="flex flex-col gap-3">
        <Skeleton className="h-7 w-48" />
        {Array.from({ length: 5 }, (_, index) => (
          <Skeleton key={index} className="h-24 w-full rounded-card" />
        ))}
      </div>
    </section>
  );
}

export default function AccountDetailLoading() {
  return <AccountDetailSkeleton />;
}
