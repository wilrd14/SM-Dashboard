import { Skeleton } from '@/shared/ui/skeleton';

const SKELETON_CARDS = [0, 1, 2, 3, 4, 5];

export default function AccountsLoading() {
  return (
    <section aria-busy="true" className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8 w-36" />
          <Skeleton className="h-5 w-64" />
        </div>
        <Skeleton className="h-11 w-40 md:h-9" />
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {SKELETON_CARDS.map((card) => (
          <div
            key={card}
            className="flex flex-col gap-4 rounded-card border border-border bg-surface p-4"
          >
            <div className="flex items-center gap-3">
              <Skeleton className="size-10 rounded-avatar" />
              <div className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-24" />
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-5 w-20" />
              <Skeleton className="h-4 w-28" />
            </div>
            <div className="border-t border-border pt-3">
              <Skeleton className="h-8 w-36" />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
