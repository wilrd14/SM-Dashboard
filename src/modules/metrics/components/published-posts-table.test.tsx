import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { PublishedPostsTable } from '@/modules/metrics/components/published-posts-table';
import type { PublishedPostsData } from '@/modules/metrics/types';

const data: PublishedPostsData = {
  items: [{
    postId: 'post-1', accountId: 'account-1', platform: 'instagram', handle: '@estudio',
    publishedAt: new Date('2026-12-19T12:00:00Z'), caption: 'Una publicación de prueba',
    permalink: 'https://instagram.com/p/demo', mediaType: 'image', thumbnailUrl: null,
    impressions: 1200, reach: 1000, engagements: 80, engagementRate: 0.08, capturedAt: null,
  }],
  total: 26, page: 2, pageSize: 25, pageCount: 2, platforms: ['instagram'],
  accountId: null, sort: { by: 'date', direction: 'desc' },
};

describe('PublishedPostsTable', () => {
  it('renders post metrics, link, filters and accessible sort state', () => {
    const html = renderToStaticMarkup(<PublishedPostsTable data={data} accounts={[]} />);
    expect(html).toContain('Una publicación de prueba');
    expect(html).toContain('1200');
    expect(html).toContain('8 %');
    expect(html).toContain('https://instagram.com/p/demo');
    expect(html).toContain('aria-sort="descending"');
    expect(html).toContain('name="platforms"');
    expect(html).toContain('name="accountId"');
    expect(html).toContain('Página 2 de 2');
  });

  it('renders an empty state without a table', () => {
    const html = renderToStaticMarkup(
      <PublishedPostsTable data={{ ...data, items: [], total: 0, page: 1, pageCount: 0 }} accounts={[]} />,
    );
    expect(html).toContain('Aún no hay publicaciones sincronizadas');
    expect(html).not.toContain('<table');
  });
});

