import { PLATFORMS } from '@/modules/metrics/schemas';
import type { DateRange, RangeDays } from '@/modules/metrics/types';
import type { Platform } from '@/shared/ui/platform-icon';

/** `/dashboard?range=30&platforms=instagram,x` (Brief §12.2); no `platforms` means all networks. */
export function dashboardHref({ range, platforms }: { range: RangeDays; platforms: Platform[] }) {
  const query = platforms.length > 0 ? `&platforms=${platforms.join(',')}` : '';
  return `/dashboard?range=${range}${query}`;
}

/** CSV download of the days and networks on screen (RF-12). */
export function exportHref({ from, to }: DateRange, platforms: Platform[]) {
  const query = platforms.length > 0 ? `&platforms=${platforms.join(',')}` : '';
  return `/api/export/metrics?from=${from}&to=${to}${query}`;
}

export function togglePlatform(selected: Platform[], platform: Platform): Platform[] {
  const next = new Set(selected);
  if (next.has(platform)) next.delete(platform);
  else next.add(platform);
  return PLATFORMS.filter((item) => next.has(item));
}
