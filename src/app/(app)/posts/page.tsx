import type { Metadata } from 'next';
import { getDashboard, getPublishedPosts } from '@/modules/metrics/service';
import { PublishedPostsTable } from '@/modules/metrics/components/published-posts-table';
import { getSession } from '@/modules/auth/session';
import { es } from '@/shared/lib/i18n/es';

export const metadata: Metadata = { title: es.pages.posts.title };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function PostsPage({ searchParams }: { searchParams: SearchParams }) {
  const [session, params] = await Promise.all([getSession(), searchParams]);
  if (!session) return null;
  const [posts, dashboard] = await Promise.all([
    getPublishedPosts(session.user.id, params),
    getDashboard(session.user.id, {}),
  ]);
  if (!posts.ok || !dashboard.ok) throw new Error('Unable to load published posts');
  return (
    <section className="flex min-w-0 flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-medium leading-8 text-text">{es.pages.posts.title}</h1>
        <p className="text-sm leading-5 text-text-muted">{es.pages.posts.description}</p>
      </header>
      <PublishedPostsTable
        data={posts.data}
        accounts={dashboard.data.accounts}
        timeZone={session.user.timezone}
      />
    </section>
  );
}
