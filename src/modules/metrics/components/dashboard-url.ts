import { PLATFORMS } from '@/modules/metrics/schemas';
import type { RangeDays } from '@/modules/metrics/types';
import type { Platform } from '@/shared/ui/platform-icon';

/** `/dashboard?range=30&platforms=instagram,x` (Brief §12.2); no `platforms` means all networks. */
export function dashboardHref({ range, platforms }: { range: RangeDays; platforms: Platform[] }) {
  const query = platforms.length > 0 ? `&platforms=${platforms.join(',')}` : '';
  return `/dashboard?range=${range}${query}`;
}

export function togglePlatform(selected: Platform[], platform: Platform): Platform[] {
  const next = new Set(selected);
  if (next.has(platform)) next.delete(platform);
  else next.add(platform);
  return PLATFORMS.filter((item) => next.has(item));
}
