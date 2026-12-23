import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { AccountDetailCharts } from '@/modules/metrics/components/account-detail-charts';
import {
  accountDetailHref,
  initialsOf,
  safeExternalUrl,
} from '@/modules/metrics/components/account-detail-data';
import { AccountDetailHeader } from '@/modules/metrics/components/account-detail-header';
import { AccountDetailRangePicker } from '@/modules/metrics/components/account-detail-range-picker';
import { AccountDetailTopPosts } from '@/modules/metrics/components/account-detail-top-posts';
import type { PostWithMetrics } from '@/modules/metrics/posts-repository';
import type { AccountSummaryWithRate } from '@/modules/metrics/types';
import type { DailyMetrics } from '@/modules/metrics/repository';

const ACCOUNT_ID = '0b7c3f5e-1d2a-4c8b-9e6f-123456789abc';
const NOW = new Date('2026-12-20T16:00:00Z');
const TIME_ZONE = 'America/Santo_Domingo';

const account: AccountSummaryWithRate = {
  accountId: ACCOUNT_ID,
  platform: 'instagram',
  handle: 'demo_instagram_1',
  displayName: 'Cuenta demo 1',
  avatarUrl: null,
  profileUrl: 'https://example.com/instagram/demo-1',
  status: 'active',
  lastSyncedAt: new Date('2026-12-20T15:48:00Z'),
  followers: 1234,
  impressions: 5000,
  reach: 3000,
  engagements: 250,
  profileViews: null,
  engagementRate: 0.083,
};

function post(index: number, rate: number | null, overrides: Partial<PostWithMetrics> = {}) {
  return {
    postId: `post-${index}`,
    accountId: ACCOUNT_ID,
    platform: 'instagram',
    handle: 'demo_instagram_1',
    publishedAt: new Date(`2026-12-${String(10 + index).padStart(2, '0')}T16:00:00Z`),
    caption: `Publicación de demostración ${index}`,
    permalink: `https://example.com/posts/demo-${index}`,
    mediaType: 'image',
    thumbnailUrl: null,
    impressions: 100,
    reach: 70,
    engagements: 10,
    engagementRate: rate,
    capturedAt: NOW,
    ...overrides,
  } satisfies PostWithMetrics;
}

const day = (date: string, values: Partial<DailyMetrics>): DailyMetrics => ({
  date,
  followers: null,
  impressions: null,
  reach: null,
  engagements: null,
  profileViews: null,
  ...values,
});

describe('accountDetailHref', () => {
  it('keeps the range in the URL of the account detail', () => {
    expect(accountDetailHref(ACCOUNT_ID, 7)).toBe(`/accounts/${ACCOUNT_ID}?range=7`);
    expect(accountDetailHref(ACCOUNT_ID, 90)).toBe(`/accounts/${ACCOUNT_ID}?range=90`);
  });
});

describe('safeExternalUrl', () => {
  it('accepts http and https and rejects other schemes', () => {
    expect(safeExternalUrl('https://example.com/posts/1')).toBe('https://example.com/posts/1');
    expect(safeExternalUrl('http://example.com/a')).toBe('http://example.com/a');
    expect(safeExternalUrl('javascript:alert(1)')).toBeNull();
    expect(safeExternalUrl('not a url')).toBeNull();
  });
});

describe('initialsOf', () => {
  it('builds up to two initials for the avatar fallback', () => {
    expect(initialsOf('Cuenta demo 1')).toBe('CD');
    expect(initialsOf('marca')).toBe('M');
    expect(initialsOf('   ')).toBe('?');
  });
});

describe('AccountDetailHeader', () => {
  it('shows name, network, profile link, status and last sync', () => {
    const html = renderToStaticMarkup(
      <AccountDetailHeader account={account} now={NOW} timeZone={TIME_ZONE} />,
    );
    expect(html).toContain('<h1');
    expect(html).toContain('Cuenta demo 1');
    expect(html).toContain('@demo_instagram_1');
    expect(html).toContain('Instagram');
    expect(html).toContain('href="https://example.com/instagram/demo-1"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('Ver perfil');
    expect(html).toContain('Activa');
    expect(html).toContain('hace 12 min');
    expect(html).toContain('CD');
  });

  it('maps a reconnect status to the reconnect badge', () => {
    const html = renderToStaticMarkup(
      <AccountDetailHeader
        account={{ ...account, status: 'needs_reauth', lastSyncedAt: null }}
        now={NOW}
        timeZone={TIME_ZONE}
      />,
    );
    expect(html).toContain('Requiere reconexión');
    expect(html).toContain('Sin sincronizar');
  });

  it('does not link to a profile URL with an unsafe scheme', () => {
    const html = renderToStaticMarkup(
      <AccountDetailHeader
        account={{ ...account, profileUrl: 'javascript:alert(1)' }}
        now={NOW}
        timeZone={TIME_ZONE}
      />,
    );
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('Ver perfil');
  });
});

describe('AccountDetailRangePicker', () => {
  it('links 7, 30 and 90 days to the same account and marks the current range', () => {
    const html = renderToStaticMarkup(
      <AccountDetailRangePicker accountId={ACCOUNT_ID} range={30} />,
    );
    expect(html).toContain(`href="/accounts/${ACCOUNT_ID}?range=7"`);
    expect(html).toContain(`href="/accounts/${ACCOUNT_ID}?range=30"`);
    expect(html).toContain(`href="/accounts/${ACCOUNT_ID}?range=90"`);
    expect(html).toMatch(/aria-current="true"[^>]*>30 días</);
    expect(html).toContain('aria-label="Rango"');
  });
});

describe('AccountDetailCharts', () => {
  const series = [
    day('2026-12-18', { followers: 1200, impressions: 100, reach: 60, engagements: 8 }),
    day('2026-12-19', { followers: 1210, impressions: 120, reach: 70, engagements: 9 }),
    day('2026-12-20', { followers: 1234, impressions: 140, reach: 80, engagements: 12 }),
  ];

  it('renders the followers, impressions/reach and interactions charts with summaries and tables', () => {
    const html = renderToStaticMarkup(
      <AccountDetailCharts series={series} platform="instagram" period="18 dic – 20 dic 2026" />,
    );
    expect(html).toContain('Seguidores por día');
    expect(html).toContain('Impresiones y alcance por día');
    expect(html).toContain('Interacciones por día');
    expect(html.match(/role="img"/g)).toHaveLength(3);
    expect(html.match(/Ver como tabla/g)).toHaveLength(3);
    expect(html).toContain('Tendencia:');
    expect(html).toContain('aria-label="Serie destacada"');
  });

  it.each([
    ['tiktok', true],
    ['x', true],
    ['instagram', false],
  ] as const)('says whether the impressions of %s are estimated: %s', (platform, estimated) => {
    const html = renderToStaticMarkup(
      <AccountDetailCharts series={series} platform={platform} period="18 dic – 20 dic 2026" />,
    );
    expect(html.includes('Impresiones (estimadas)</button>')).toBe(estimated);
    // 100 + 120 + 140 impressions, in the text summary of the chart.
    expect(html).toContain(estimated ? 'Impresiones (estimadas): 360.' : 'Impresiones: 360.');
    for (const label of ['Seguidores', 'Alcance', 'Interacciones']) {
      expect(html).toContain(`${label}</button>`);
    }
  });

  it('shows the empty period text in every chart without data', () => {
    const html = renderToStaticMarkup(
      <AccountDetailCharts
        series={[day('2026-12-18', {}), day('2026-12-19', {})]}
        platform="instagram"
        period="18 dic – 19 dic 2026"
      />,
    );
    expect(
      html.match(/No hay datos en este periodo\. Prueba con un rango más amplio\./g),
    ).toHaveLength(3);
    expect(html).not.toContain('role="img"');
  });
});

describe('AccountDetailTopPosts', () => {
  it('lists the posts in the order received with excerpt, date, rate and external link', () => {
    const posts = [post(1, 0.25), post(2, 0.18), post(3, 0.12), post(4, 0.08), post(5, null)];
    const html = renderToStaticMarkup(
      <AccountDetailTopPosts posts={posts} platform="instagram" timeZone={TIME_ZONE} />,
    );
    expect(html).toContain('Mejores publicaciones');
    expect(html.match(/<li /g)).toHaveLength(5);
    const positions = posts.map((item) => html.indexOf(item.caption ?? ''));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(html).toContain('href="https://example.com/posts/demo-1"');
    expect(html.match(/rel="noopener noreferrer"/g)).toHaveLength(5);
    expect(html.match(/target="_blank"/g)).toHaveLength(5);
    expect(html.match(/Ver en Instagram/g)).toHaveLength(5);
    expect(html).toContain('25');
    expect(html).toContain('No disponible');
    expect(html).toContain('line-clamp-2');
    expect(html).toContain('11 dic 2026');
  });

  it('shows a placeholder when the post has no thumbnail and the caption is missing', () => {
    const html = renderToStaticMarkup(
      <AccountDetailTopPosts
        posts={[post(1, 0.1, { caption: null, thumbnailUrl: 'https://example.com/t.jpg' })]}
        platform="x"
        timeZone={TIME_ZONE}
      />,
    );
    expect(html).toContain('Sin texto');
    expect(html).toContain('https://example.com/t.jpg');
    expect(html).toContain('Ver en X');

    const fallback = renderToStaticMarkup(
      <AccountDetailTopPosts posts={[post(2, 0.1)]} platform="x" timeZone={TIME_ZONE} />,
    );
    expect(fallback).toContain('data-thumbnail="placeholder"');
  });

  it('shows the empty state when there are no posts in the period', () => {
    const html = renderToStaticMarkup(
      <AccountDetailTopPosts posts={[]} platform="instagram" timeZone={TIME_ZONE} />,
    );
    expect(html).toContain('No hay publicaciones en este periodo. Prueba con un rango más amplio.');
    expect(html).not.toContain('<li ');
  });

  it('does not render a link with an unsafe permalink', () => {
    const html = renderToStaticMarkup(
      <AccountDetailTopPosts
        posts={[post(1, 0.1, { permalink: 'javascript:alert(1)' })]}
        platform="instagram"
        timeZone={TIME_ZONE}
      />,
    );
    expect(html).not.toContain('javascript:');
  });
});
