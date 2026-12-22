import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { AccountsTable } from '@/modules/metrics/components/accounts-table';
import { ReauthBanners } from '@/modules/metrics/components/reauth-banners';
import type { AccountSummaryWithRate } from '@/modules/metrics/types';

const account: AccountSummaryWithRate = {
  accountId: '0b7c3f5e-1d2a-4c8b-9e6f-123456789abc',
  platform: 'instagram',
  handle: 'marca',
  displayName: 'Marca',
  avatarUrl: null,
  profileUrl: 'https://instagram.com/marca',
  status: 'active',
  lastSyncedAt: null,
  followers: 1234,
  impressions: null,
  reach: null,
  engagements: null,
  profileViews: null,
  engagementRate: null,
};

describe('AccountsTable', () => {
  it('links each account to its detail and never shows a fake zero', () => {
    const html = renderToStaticMarkup(<AccountsTable accounts={[account]} />);
    expect(html).toContain(`href="/accounts/${account.accountId}"`);
    expect(html).toContain('1.234');
    expect(html.match(/No disponible/g)).toHaveLength(2);
    expect(html).toContain('role="group" aria-label="Por cuenta" tabindex="0"');
  });
});

describe('ReauthBanners', () => {
  it('names the account and links to the reconnect flow', () => {
    const html = renderToStaticMarkup(
      <ReauthBanners accounts={[{ id: 'abc', platform: 'instagram', handle: '@marca' }]} />,
    );
    expect(html).toContain('Instagram · @marca necesita que vuelvas a conectarla');
    expect(html).toContain('href="/api/connect/instagram?accountId=abc"');
    expect(html).toContain('Reconectar');
  });

  it('renders nothing without affected accounts', () => {
    expect(renderToStaticMarkup(<ReauthBanners accounts={[]} />)).toBe('');
  });
});
