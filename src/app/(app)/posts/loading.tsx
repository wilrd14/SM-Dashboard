import { es } from '@/shared/lib/i18n/es';
import { Skeleton } from '@/shared/ui/skeleton';

export default function PostsLoading() {
  return (
    <section aria-busy="true" className="flex flex-col gap-5">
      <h1 className="text-2xl font-medium leading-8 text-text">{es.pages.posts.title}</h1>
      <Skeleton className="h-20 w-full" />
      <Skeleton className="h-[420px] w-full" />
    </section>
  );
}
