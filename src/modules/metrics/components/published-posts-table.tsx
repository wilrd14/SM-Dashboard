import {
  ChevronLeft,
  ChevronRight,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';

import type { AccountSummaryWithRate, PublishedPostsData } from '@/modules/metrics/types';
import { es } from '@/shared/lib/i18n/es';
import { EmptyState } from '@/shared/ui/empty-state';
import { cn } from '@/shared/ui/cn';
import { PlatformIcon } from '@/shared/ui/platform-icon';
import { TableScroll } from '@/shared/ui/table-scroll';

type Props = { data: PublishedPostsData; accounts: AccountSummaryWithRate[]; timeZone: string };

function postsUrl(
  data: PublishedPostsData,
  changes: Partial<{
    page: number;
    sort: 'date' | 'rate';
    dir: 'asc' | 'desc';
    platforms: string;
    accountId: string;
  }>,
) {
  const params = new URLSearchParams();
  const platforms = changes.platforms ?? data.platforms.join(',');
  const accountId = changes.accountId ?? data.accountId ?? '';
  if (platforms) params.set('platforms', platforms);
  if (accountId) params.set('accountId', accountId);
  params.set('sort', changes.sort ?? data.sort.by);
  params.set('dir', changes.dir ?? data.sort.direction);
  params.set('page', String(changes.page ?? data.page));
  return `/posts?${params.toString()}`;
}

function SortLink({
  label,
  ariaLabel,
  by,
  data,
  className,
}: {
  label: string;
  ariaLabel: string;
  by: 'date' | 'rate';
  data: PublishedPostsData;
  className: string;
}) {
  const active = data.sort.by === by;
  const direction = active && data.sort.direction === 'desc' ? 'asc' : 'desc';
  const Icon = active ? (data.sort.direction === 'desc' ? ArrowDown : ArrowUp) : ArrowUpDown;
  const ariaSort = active ? (data.sort.direction === 'desc' ? 'descending' : 'ascending') : 'none';
  return (
    <th scope="col" aria-sort={ariaSort} className={cn('px-4 py-3 font-medium', className)}>
      <Link
        aria-label={ariaLabel}
        className="inline-flex min-h-11 items-center gap-1 rounded-control focus-visible:outline-2 focus-visible:outline-focus"
        href={postsUrl(data, { sort: by, dir: direction, page: 1 })}
      >
        {label}
        <Icon aria-hidden className="size-[18px]" strokeWidth={1.5} />
      </Link>
    </th>
  );
}

/** Previous or next page; without `href` it is announced as disabled and takes no focus. */
function PageLink({ label, icon: Icon, href }: { label: string; icon: LucideIcon; href?: string }) {
  const className =
    'inline-flex size-11 items-center justify-center rounded-control border border-border focus-visible:outline-2 focus-visible:outline-focus';
  const icon = <Icon aria-hidden className="size-[18px]" strokeWidth={1.5} />;
  return href ? (
    <Link aria-label={label} className={className} href={href}>
      {icon}
    </Link>
  ) : (
    <span
      role="link"
      aria-disabled="true"
      aria-label={label}
      className={cn(className, 'opacity-40')}
    >
      {icon}
    </span>
  );
}

export function PublishedPostsTable({ data, accounts, timeZone }: Props) {
  const post = es.pages.posts;
  const hasActiveFilters = data.platforms.length > 0 || Boolean(data.accountId);
  const formatNumber = (value: number | null) =>
    value === null ? post.unavailable : new Intl.NumberFormat('es-ES').format(value);
  const formatRate = (value: number | null) =>
    value === null
      ? post.unavailable
      : `${new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 }).format(value * 100)} %`;
  const dateFormat = new Intl.DateTimeFormat('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone,
  });
  return (
    <div className="flex flex-col gap-4">
      <form
        action="/posts"
        method="get"
        className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4 sm:flex-row sm:items-end"
      >
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm text-text">
          {post.filterPlatform}
          <select
            name="platforms"
            defaultValue={data.platforms.join(',')}
            className="h-11 rounded-control border border-border bg-bg px-3 focus-visible:outline-2 focus-visible:outline-focus"
          >
            <option value="">{post.allPlatforms}</option>
            {Object.entries(es.platforms).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm text-text">
          {post.filterAccount}
          <select
            name="accountId"
            defaultValue={data.accountId ?? ''}
            className="h-11 rounded-control border border-border bg-bg px-3 focus-visible:outline-2 focus-visible:outline-focus"
          >
            <option value="">{post.allAccounts}</option>
            {accounts.map((account) => (
              <option key={account.accountId} value={account.accountId}>
                {es.platforms[account.platform]} · {account.handle}
              </option>
            ))}
          </select>
        </label>
        <input type="hidden" name="sort" value={data.sort.by} />
        <input type="hidden" name="dir" value={data.sort.direction} />
        <button
          className="h-11 rounded-control bg-primary px-4 text-sm font-medium text-primary-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          type="submit"
        >
          {post.applyFilters}
        </button>
      </form>
      {data.items.length === 0 ? (
        data.total > 0 ? (
          <EmptyState
            icon={ArrowUpDown}
            title={post.pageMissing}
            description={post.pageMissingDescription(data.pageCount)}
            action={
              <Link
                className="inline-flex min-h-11 items-center rounded-control text-primary underline focus-visible:outline-2 focus-visible:outline-focus"
                href={postsUrl(data, { page: data.pageCount })}
              >
                {post.lastPage}
              </Link>
            }
          />
        ) : hasActiveFilters ? (
          <EmptyState
            icon={ArrowUpDown}
            title={post.filteredEmpty}
            description={post.filteredEmptyDescription}
            action={
              <Link
                className="inline-flex min-h-11 items-center rounded-control text-primary underline focus-visible:outline-2 focus-visible:outline-focus md:min-h-0"
                href="/posts"
              >
                {post.clearFilters}
              </Link>
            }
          />
        ) : (
          <EmptyState icon={ArrowUpDown} title={post.title} description={post.empty} />
        )
      ) : (
        <>
          <TableScroll label={post.title} className="rounded-card border border-border bg-surface">
            <table className="w-full min-w-[820px] border-collapse text-sm text-text">
              <thead className="border-b border-border bg-surface-2">
                <tr>
                  <SortLink
                    label={post.date}
                    ariaLabel={post.sortByDate}
                    by="date"
                    data={data}
                    className="text-left"
                  />
                  <th scope="col" className="px-4 py-3 text-left font-medium">
                    {post.account}
                  </th>
                  <th scope="col" className="px-4 py-3 text-left font-medium">
                    {post.excerpt}
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">
                    {post.impressions}
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">
                    {post.engagements}
                  </th>
                  <SortLink
                    label={post.rate}
                    ariaLabel={post.sortByRate}
                    by="rate"
                    data={data}
                    className="text-right"
                  />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.items.map((item) => (
                  <tr key={item.postId} className="hover:bg-surface-2">
                    <td className="whitespace-nowrap px-4 py-4">
                      <Link
                        className="touch-area rounded-control focus-visible:outline-2 focus-visible:outline-focus"
                        aria-label={post.publishedAt(dateFormat.format(item.publishedAt))}
                        href={item.permalink}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {dateFormat.format(item.publishedAt)}
                      </Link>
                    </td>
                    <td className="px-4 py-4">
                      <span className="inline-flex items-center gap-2">
                        <PlatformIcon platform={item.platform} />
                        {item.handle}
                      </span>
                    </td>
                    <td className="max-w-[280px] truncate px-4 py-4">
                      <Link
                        className="touch-area rounded-control focus-visible:outline-2 focus-visible:outline-focus"
                        href={item.permalink}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={item.caption ?? post.noCaption}
                        title={item.caption ?? post.noCaption}
                      >
                        {item.caption ?? post.noCaption}
                      </Link>
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 text-right tabular-nums">
                      {formatNumber(item.impressions)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 text-right tabular-nums">
                      {formatNumber(item.engagements)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 text-right tabular-nums">
                      {formatRate(item.engagementRate)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
          <nav aria-label={post.title} className="flex items-center justify-between gap-3">
            <span className="text-sm text-text-muted">{post.page(data.page, data.pageCount)}</span>
            <div className="flex gap-2">
              <PageLink
                label={post.previous}
                icon={ChevronLeft}
                href={data.page > 1 ? postsUrl(data, { page: data.page - 1 }) : undefined}
              />
              <PageLink
                label={post.next}
                icon={ChevronRight}
                href={
                  data.page < data.pageCount ? postsUrl(data, { page: data.page + 1 }) : undefined
                }
              />
            </div>
          </nav>
        </>
      )}
    </div>
  );
}
