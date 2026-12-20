import { ExternalLink, ImageOff, Newspaper } from 'lucide-react';

import {
  cssImageUrl,
  formatPostDate,
  formatPostDateTime,
  safeExternalUrl,
} from '@/modules/metrics/components/account-detail-data';
import { formatPercent } from '@/modules/metrics/components/format';
import type { PostWithMetrics } from '@/modules/metrics/posts-repository';
import { es } from '@/shared/lib/i18n/es';
import { EmptyState } from '@/shared/ui/empty-state';
import type { Platform } from '@/shared/ui/platform-icon';

type AccountDetailTopPostsProps = {
  posts: PostWithMetrics[];
  platform: Platform;
  timeZone: string;
};

const copy = es.pages.accountDetail;

function Thumbnail({ url }: { url: string | null }) {
  const safe = safeExternalUrl(url);
  if (safe) {
    return (
      <span
        role="img"
        aria-label={copy.thumbnail}
        className="size-16 shrink-0 rounded-control bg-surface-2 bg-cover bg-center"
        style={{ backgroundImage: cssImageUrl(safe) }}
      />
    );
  }
  return (
    <span
      data-thumbnail="placeholder"
      aria-hidden
      className="flex size-16 shrink-0 items-center justify-center rounded-control bg-surface-2 text-text-muted"
    >
      <ImageOff className="size-4" strokeWidth={1.5} />
    </span>
  );
}

function PostCard({
  post,
  platform,
  timeZone,
}: {
  post: PostWithMetrics;
  platform: Platform;
  timeZone: string;
}) {
  const permalink = safeExternalUrl(post.permalink);
  const caption = post.caption?.trim() ? post.caption : copy.noCaption;
  return (
    <li className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4 sm:flex-row sm:items-center">
      <Thumbnail url={post.thumbnailUrl} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="line-clamp-2 text-sm leading-5 break-words text-text">{caption}</p>
        <p className="text-xs leading-4 text-text-muted">
          <time
            dateTime={post.publishedAt.toISOString()}
            title={formatPostDateTime(post.publishedAt, timeZone)}
          >
            {formatPostDate(post.publishedAt, timeZone)}
          </time>
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 sm:justify-end">
        <p className="flex flex-col sm:items-end">
          <span className="text-xs leading-4 text-text-muted">{copy.rate}</span>
          {post.engagementRate === null ? (
            <span className="text-sm leading-5 text-text-muted">{es.metrics.unavailable}</span>
          ) : (
            <span className="font-mono text-sm leading-5 font-medium tabular-nums text-text">
              {formatPercent(post.engagementRate)}
            </span>
          )}
        </p>
        {permalink ? (
          <a
            href={permalink}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-control text-sm leading-5 font-medium whitespace-nowrap text-primary hover:underline"
          >
            {copy.viewOn(es.platforms[platform])}
            <ExternalLink aria-hidden className="size-4" strokeWidth={1.5} />
            <span className="sr-only">{copy.opensNewTab}</span>
          </a>
        ) : null}
      </div>
    </li>
  );
}

/** The 5 posts with the best engagement rate in the range, as returned by the service. */
export function AccountDetailTopPosts({ posts, platform, timeZone }: AccountDetailTopPostsProps) {
  return (
    <section aria-labelledby="account-top-posts-title" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id="account-top-posts-title" className="text-lg leading-7 font-medium text-text">
          {copy.topPosts}
        </h2>
        <p className="text-sm leading-5 text-text-muted">{copy.topPostsHint}</p>
      </div>
      {posts.length === 0 ? (
        <EmptyState icon={Newspaper} title={copy.noPostsTitle} description={copy.noPosts} />
      ) : (
        <ol className="flex flex-col gap-3">
          {posts.slice(0, 5).map((post) => (
            <PostCard key={post.postId} post={post} platform={platform} timeZone={timeZone} />
          ))}
        </ol>
      )}
    </section>
  );
}
