import { PLATFORMS } from '@/modules/metrics/schemas';
import type { RangeDays } from '@/modules/metrics/types';
import type { Platform } from '@/shared/ui/platform-icon';

/** Range and networks of the dashboard, as in its URL; no networks means all. */
export type DashboardSelection = { range: RangeDays; platforms: Platform[] };

/** `/dashboard?range=30&platforms=instagram,x` (Brief §12.2); no `platforms` means all networks. */
export function dashboardHref({ range, platforms }: DashboardSelection) {
  const query = platforms.length > 0 ? `&platforms=${platforms.join(',')}` : '';
  return `/dashboard?range=${range}${query}`;
}

/** CSV download of the chosen networks and days, `to` being the last one (RF-12). */
export function exportHref({ range, platforms }: DashboardSelection, to: string) {
  const from = new Date(Date.parse(to) - (range - 1) * 86_400_000).toISOString().slice(0, 10);
  const query = platforms.length > 0 ? `&platforms=${platforms.join(',')}` : '';
  return `/api/export/metrics?from=${from}&to=${to}${query}`;
}

export function togglePlatform(selected: Platform[], platform: Platform): Platform[] {
  const next = new Set(selected);
  if (next.has(platform)) next.delete(platform);
  else next.add(platform);
  return PLATFORMS.filter((item) => next.has(item));
}
