import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { DashboardOverview } from '@/modules/metrics/components/dashboard-overview';
import type { AccountSummaryWithRate, DashboardSeriesDay } from '@/modules/metrics/types';
import { TooltipProvider } from '@/shared/ui/tooltip';

const empty = {
  followers: null,
  impressions: null,
  reach: null,
  engagements: null,
  profileViews: null,
};
const kpi = { value: null, previous: null, change: null };

const account = (platform: 'youtube' | 'tiktok', followers: number): AccountSummaryWithRate => ({
  ...empty,
  accountId: platform,
  platform,
  handle: platform,
  displayName: platform,
  avatarUrl: null,
  profileUrl: `https://example.com/${platform}`,
  status: 'active',
  lastSyncedAt: null,
  followers,
  engagementRate: null,
});

function render(impressions: number | null, tiktok: number | null = null) {
  const series: DashboardSeriesDay[] = [
    {
      date: '2026-12-22',
      total: { ...empty, impressions, followers: 57 },
      platforms: [
        { ...empty, platform: 'tiktok', followers: 50, impressions: tiktok },
        { ...empty, platform: 'youtube', followers: 7, impressions },
      ],
    },
  ];
  return renderToStaticMarkup(
    <TooltipProvider>
      <DashboardOverview
        kpis={{
          followers: kpi,
          impressions: { ...kpi, value: impressions },
          reach: kpi,
          engagements: kpi,
          engagementRate: kpi,
        }}
        series={series}
        accounts={[account('tiktok', 50), account('youtube', 7)]}
        range={30}
        period="23 nov – 22 dic 2026"
      />
    </TooltipProvider>,
  );
}

describe('DashboardOverview', () => {
  it('charts and highlights only networks with data in the metric', () => {
    const html = render(12);
    expect(html).toMatch(/aria-pressed="true"[^>]*><span[^>]*><\/span>YouTube<\/button>/);
    expect(html).not.toContain('TikTok');
  });

  it('marks the networks whose impressions are estimated', () => {
    const html = render(12, 5);
    expect(html).toContain('TikTok (estimado)</button>');
    expect(html).toContain('YouTube</button>');
  });

  it('keeps the empty text when no network has data in the metric', () => {
    const html = render(null);
    expect(html).toContain('No hay datos en este periodo. Prueba con un rango más amplio.');
    expect(html).not.toContain('Ver como tabla');
  });
});
