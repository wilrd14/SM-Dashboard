import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AccountDetailData } from '@/modules/metrics/types';

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  getAccountDetail: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));

vi.mock('@/modules/auth/session', () => ({ requireUser: mocks.requireUser }));
vi.mock('@/modules/metrics/service', () => ({ getAccountDetail: mocks.getAccountDetail }));
vi.mock('next/navigation', () => ({
  notFound: mocks.notFound,
  useRouter: () => ({ refresh: vi.fn() }),
}));

import AccountDetailPage from '@/app/(app)/accounts/[id]/page';

const ACCOUNT_ID = '0b7c3f5e-1d2a-4c8b-9e6f-123456789abc';

const detail: AccountDetailData = {
  range: 7,
  current: { from: '2026-12-14', to: '2026-12-20' },
  account: {
    accountId: ACCOUNT_ID,
    platform: 'instagram',
    handle: 'demo_instagram_1',
    displayName: 'Cuenta demo 1',
    avatarUrl: null,
    profileUrl: 'https://example.com/instagram/demo-1',
    status: 'needs_reauth',
    lastSyncedAt: null,
    followers: 1234,
    impressions: 500,
    reach: 300,
    engagements: 25,
    profileViews: null,
    engagementRate: 0.05,
  },
  series: [
    {
      date: '2026-12-20',
      followers: 1234,
      impressions: 500,
      reach: 300,
      engagements: 25,
      profileViews: null,
    },
  ],
  topPosts: [5, 4, 3, 2, 1].map((n) => ({
    postId: `post-${n}`,
    accountId: ACCOUNT_ID,
    platform: 'instagram' as const,
    handle: 'demo_instagram_1',
    publishedAt: new Date('2026-12-18T16:00:00Z'),
    caption: `Publicación ${n}`,
    permalink: `https://example.com/posts/${n}`,
    mediaType: 'image' as const,
    thumbnailUrl: null,
    impressions: 100,
    reach: 70,
    engagements: n,
    engagementRate: n / 100,
    capturedAt: null,
  })),
};

async function renderPage(id = ACCOUNT_ID, searchParams: Record<string, string> = {}) {
  const element = await AccountDetailPage({
    params: Promise.resolve({ id }),
    searchParams: Promise.resolve(searchParams),
  });
  // The page wraps its content in Suspense; resolve the async child to inspect its markup.
  const child = (
    element as {
      props: { children: { type: (props: unknown) => Promise<unknown>; props: unknown } };
    }
  ).props.children;
  const resolved = await child.type(child.props);
  return renderToStaticMarkup(resolved as React.ReactElement);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireUser.mockResolvedValue({
    ok: true,
    data: { user: { id: 'user-1', email: 'owner@example.com', timezone: 'America/Santo_Domingo' } },
  });
});

describe('AccountDetailPage', () => {
  it('renders the header, the range, three charts and the top posts', async () => {
    mocks.getAccountDetail.mockResolvedValue({ ok: true, data: detail });

    const html = await renderPage(ACCOUNT_ID, { range: '7' });

    expect(mocks.getAccountDetail).toHaveBeenCalledWith('user-1', ACCOUNT_ID, { range: '7' });
    expect(html).toContain('Cuenta demo 1');
    expect(html).toContain(`href="/accounts/${ACCOUNT_ID}?range=7"`);
    expect(html).toContain('Seguidores por día');
    expect(html).toContain('Impresiones y alcance por día');
    expect(html).toContain('Interacciones por día');
    expect(html).toContain('Mejores publicaciones');
    expect(html.match(/Ver en Instagram/g)).toHaveLength(5);
    expect(html.indexOf('Publicación 5')).toBeLessThan(html.indexOf('Publicación 1'));
    expect(html).toContain('14 dic – 20 dic 2026');
  });

  it('answers 404 when the account does not exist or belongs to another user', async () => {
    mocks.getAccountDetail.mockResolvedValue({
      ok: false,
      error: { code: 'NOT_FOUND', message: 'Cuenta no encontrada' },
    });

    await expect(renderPage('6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b')).rejects.toThrow(
      'NEXT_NOT_FOUND',
    );
    expect(mocks.notFound).toHaveBeenCalled();
  });

  it('shows the load error for other service failures', async () => {
    mocks.getAccountDetail.mockResolvedValue({
      ok: false,
      error: { code: 'INTERNAL', message: 'boom' },
    });

    const html = await renderPage();

    expect(html).toContain('No pudimos cargar estas métricas.');
    expect(html).toContain('Reintentar');
    expect(mocks.notFound).not.toHaveBeenCalled();
  });
});
