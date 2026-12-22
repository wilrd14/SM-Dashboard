import type { Page } from '@playwright/test';

import { addPosts, createAccount, daysAgo } from './support/database';
import { expect, test } from './support/fixtures';

// F2 — Published posts (RF-07).

/** Body rows in the order shown. */
function postRows(page: Page) {
  return page.getByRole('row').filter({ has: page.getByRole('cell') });
}

async function createPostsOnTwoAccounts(): Promise<void> {
  const cafe = await createAccount({ platform: 'instagram', handle: 'cafe' });
  const canal = await createAccount({ platform: 'youtube', handle: 'canal' });
  await addPosts(cafe, [
    {
      caption: 'Reciente floja',
      publishedAt: daysAgo(1),
      impressions: 1500,
      reach: 1000,
      engagements: 10,
    },
    {
      caption: 'Antigua buena',
      publishedAt: daysAgo(20),
      impressions: 300,
      reach: 200,
      engagements: 50,
    },
  ]);
  await addPosts(canal, [
    {
      caption: 'Vídeo medio',
      publishedAt: daysAgo(10),
      impressions: 1000,
      reach: null,
      engagements: 100,
    },
    {
      caption: 'Sin métricas',
      publishedAt: daysAgo(15),
      impressions: null,
      reach: null,
      engagements: null,
    },
  ]);
}

test('without synced posts the page explains why it is empty', async ({ page }) => {
  await page.goto('/posts');
  await expect(page.getByText(/^Aún no hay publicaciones sincronizadas\./)).toBeVisible();
});

test('posts are listed newest first and can be sorted by date and by rate', async ({ page }) => {
  await createPostsOnTwoAccounts();
  await page.goto('/posts');

  const rows = postRows(page);
  await expect(rows).toContainText([
    'Reciente floja',
    'Vídeo medio',
    'Sin métricas',
    'Antigua buena',
  ]);
  await expect(rows.nth(0)).toContainText(/cafe.*1500.*10.*1 %/);
  // No reach: the rate uses impressions. No metrics at all: never shown as 0.
  await expect(rows.nth(1)).toContainText(/canal.*1000.*100.*10 %/);
  await expect(rows.nth(2).getByRole('cell', { name: 'No disponible' })).toHaveCount(3);

  await page.getByRole('link', { name: 'Ordenar por fecha' }).click();
  await expect(page.getByRole('columnheader', { name: 'Ordenar por fecha' })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
  await expect(rows).toContainText([
    'Antigua buena',
    'Sin métricas',
    'Vídeo medio',
    'Reciente floja',
  ]);

  await page.getByRole('link', { name: 'Ordenar por tasa' }).click();
  await expect(rows).toContainText([
    'Antigua buena',
    'Vídeo medio',
    'Reciente floja',
    'Sin métricas',
  ]);
  await page.getByRole('link', { name: 'Ordenar por tasa' }).click();
  await expect(rows).toContainText([
    'Reciente floja',
    'Vídeo medio',
    'Antigua buena',
    'Sin métricas',
  ]);
});

test('posts can be filtered by network and by account, keeping the order', async ({ page }) => {
  await createPostsOnTwoAccounts();
  await page.goto('/posts?sort=rate&dir=desc');
  const rows = postRows(page);
  const network = page.getByRole('combobox', { name: 'Red' });
  const account = page.getByRole('combobox', { name: 'Cuenta' });
  const apply = page.getByRole('button', { name: 'Aplicar filtros' });

  await network.selectOption({ label: 'Instagram' });
  await apply.click();
  await expect(rows).toHaveCount(2);
  await expect(rows).toContainText(['Antigua buena', 'Reciente floja']);

  await network.selectOption({ label: 'Todas las redes' });
  await account.selectOption({ label: 'YouTube · canal' });
  await apply.click();
  await expect(rows).toHaveCount(2);
  await expect(rows).toContainText(['Vídeo medio', 'Sin métricas']);

  // An account of another network matches nothing; the filters can be removed from there.
  await network.selectOption({ label: 'Instagram' });
  await apply.click();
  await expect(page.getByText('Ninguna publicación coincide con estos filtros.')).toBeVisible();
  await page.getByRole('link', { name: 'Quitar filtros' }).click();
  await expect(rows).toHaveCount(4);
});

async function createPages(posts: number): Promise<void> {
  const account = await createAccount();
  await addPosts(
    account,
    Array.from({ length: posts }, (_, index) => ({
      caption: `Publicación ${index + 1}.`,
      publishedAt: daysAgo(index + 1),
      reach: 100,
      engagements: 1,
    })),
  );
}

test('the list shows 25 posts per page', async ({ page }) => {
  await createPages(26);
  await page.goto('/posts');

  await expect(postRows(page)).toHaveCount(25);
  await expect(page.getByText('Página 1 de 2')).toBeVisible();
  await page.getByRole('link', { name: 'Página siguiente' }).click();
  await expect(page.getByText('Página 2 de 2')).toBeVisible();
  await expect(postRows(page)).toHaveCount(1);
  await expect(postRows(page)).toContainText('Publicación 26.');
});

test('a page past the last one does not claim that there are no posts', async ({ page }) => {
  await createPages(26);
  await page.goto('/posts?sort=date&dir=asc&page=3');
  await expect(page.getByRole('heading', { name: 'Esta página no existe.' })).toBeVisible();
  await expect(page.getByText(/^Aún no hay publicaciones sincronizadas\./)).toHaveCount(0);

  // The way back keeps the order of the list.
  await page.getByRole('link', { name: 'Ir a la última página' }).click();
  await expect(page.getByText('Página 2 de 2')).toBeVisible();
  await expect(postRows(page)).toContainText('Publicación 1.');
});
