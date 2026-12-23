import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { PublishedPostsTable } from '@/modules/metrics/components/published-posts-table';
import type { PublishedPostsData } from '@/modules/metrics/types';

const data: PublishedPostsData = {
  items: [
    {
      postId: 'post-1',
      accountId: 'account-1',
      platform: 'instagram',
      handle: '@estudio',
      publishedAt: new Date('2026-12-19T12:00:00Z'),
      caption: 'Una publicación de prueba',
      permalink: 'https://instagram.com/p/demo',
      mediaType: 'image',
      thumbnailUrl: null,
      impressions: 1200,
      reach: 1000,
      engagements: 80,
      engagementRate: 0.08,
      capturedAt: null,
    },
  ],
  total: 26,
  page: 2,
  pageSize: 25,
  pageCount: 2,
  platforms: ['instagram'],
  accountId: null,
  sort: { by: 'date', direction: 'desc' },
};

describe('PublishedPostsTable', () => {
  it('renders post metrics, link, filters and accessible sort state', () => {
    const html = renderToStaticMarkup(
      <PublishedPostsTable data={data} accounts={[]} timeZone="UTC" />,
    );
    expect(html).toContain('Una publicación de prueba');
    expect(html).toContain('1200');
    expect(html).toContain('8 %');
    expect(html).toContain('https://instagram.com/p/demo');
    expect(html).toContain('aria-sort="descending"');
    expect(html).toContain('name="platforms"');
    expect(html).toContain('name="accountId"');
    expect(html).toContain('Página 2 de 2');
    expect(html).toContain('role="group" aria-label="Publicaciones" tabindex="0"');
  });

  it('renders an empty state without a table', () => {
    const html = renderToStaticMarkup(
      <PublishedPostsTable
        data={{
          ...data,
          items: [],
          total: 0,
          page: 1,
          pageCount: 0,
          platforms: [],
          accountId: null,
        }}
        accounts={[]}
        timeZone="UTC"
      />,
    );
    expect(html).toContain('Aún no hay publicaciones sincronizadas');
    expect(html).not.toContain('<table');
  });

  it('keeps filters visible and offers a reset link when active filters return no posts', () => {
    const html = renderToStaticMarkup(
      <PublishedPostsTable
        data={{
          ...data,
          items: [],
          total: 0,
          page: 1,
          pageCount: 0,
          platforms: ['youtube'],
          accountId: 'account-1',
        }}
        accounts={[]}
        timeZone="UTC"
      />,
    );
    expect(html).toContain('<form');
    expect(html).toContain('Ninguna publicación coincide con estos filtros.');
    const reset = html.match(/<a [^>]*href="\/posts"[^>]*>Quitar filtros<\/a>/)?.[0];
    expect(reset).toContain('min-h-11');
  });

  it('says that a page past the last one does not exist and links to the last one', () => {
    const html = renderToStaticMarkup(
      <PublishedPostsTable data={{ ...data, items: [], page: 9 }} accounts={[]} timeZone="UTC" />,
    );
    expect(html).toContain('Esta página no existe.');
    expect(html).toContain('La lista solo tiene 2 páginas.');
    expect(html).toContain(
      'href="/posts?platforms=instagram&amp;sort=date&amp;dir=desc&amp;page=2"',
    );
    expect(html).not.toContain('Aún no hay publicaciones sincronizadas');
    expect(html).not.toContain('Ninguna publicación coincide con estos filtros.');
  });

  it('uses the user timezone for dates and links the excerpt to the original post', () => {
    const html = renderToStaticMarkup(
      <PublishedPostsTable
        data={{
          ...data,
          items: data.items.map((item) => ({
            ...item,
            publishedAt: new Date('2026-12-19T01:00:00Z'),
          })),
        }}
        accounts={[]}
        timeZone="America/Los_Angeles"
      />,
    );
    expect(html).toContain('18 dic 2026');
    expect(html.match(/href="https:\/\/instagram\.com\/p\/demo"/g)).toHaveLength(2);
    expect(html).toContain('Una publicación de prueba');
  });
});
