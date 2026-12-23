import type { Page } from '@playwright/test';

import { createAccount } from './support/database';
import { expect, test } from './support/fixtures';

/** Checks which entry is marked, in the side menu and in the bottom one (both are in the page). */
async function expectCurrentEntry(page: Page, href: string): Promise<void> {
  const marked = () =>
    page
      .locator('nav a[aria-current="page"]')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
  await expect.poll(marked).toEqual([href, href]);
}

test('the menus mark the visible page after navigating normally', async ({ page }) => {
  await page.goto('/dashboard');
  await expectCurrentEntry(page, '/dashboard');

  await page.getByRole('link', { name: 'Publicaciones' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Publicaciones' })).toBeVisible();
  await expectCurrentEntry(page, '/posts');
});

test('the menus mark the visible page when a link is clicked while the page still loads', async ({
  page,
}) => {
  const hydrationErrors: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('hydrated but some attributes')) hydrationErrors.push('mismatch');
  });
  // Clicks as soon as React owns the page, when the menus have not hydrated yet. React exposes no
  // public signal for that moment, so this looks for the key it adds to the elements it owns.
  await page.addInitScript(() => {
    const clickWhenReady = () => {
      const link = document.querySelector<HTMLElement>('main a[href="/accounts"]');
      const owned = Object.keys(document.body ?? {}).some((key) => key.startsWith('__reactFiber'));
      if (link && owned) link.click();
      else requestAnimationFrame(clickWhenReady);
    };
    clickWhenReady();
  });
  await page.goto('/dashboard');

  await expect(page.getByRole('heading', { level: 1, name: 'Cuentas' })).toBeVisible();
  await expectCurrentEntry(page, '/accounts');
  expect(hydrationErrors).toEqual([]);
});

test('every screen has its own tab title, which never names an account', async ({ page }) => {
  const account = await createAccount({ displayName: 'Café Luna' });
  const titles = {
    '/dashboard': 'Dashboard',
    '/posts': 'Publicaciones',
    '/accounts': 'Cuentas',
    [`/accounts/${account}`]: 'Detalle de cuenta',
    '/accounts/not-an-id': 'Detalle de cuenta',
    '/settings': 'Ajustes',
    '/no-existe': 'Página no encontrada',
  };
  for (const [path, title] of Object.entries(titles)) {
    await page.goto(path);
    await expect(page).toHaveTitle(`${title} · SM-Dashboard`);
  }
});

test('an unknown address answers 404 in Spanish, with the menus and the theme', async ({
  page,
  baseURL,
}) => {
  await page.context().addCookies([{ name: 'theme', value: 'dark', url: baseURL ?? '' }]);
  expect((await page.goto('/no-existe'))?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'Página no encontrada' })).toBeVisible();
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  await expect(page.locator('nav a[aria-current="page"]')).toHaveCount(0);

  await page.getByRole('main').getByRole('link', { name: 'Ir al dashboard' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto('/no-existe');
  await page.getByRole('link', { name: 'Cuentas' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Cuentas' })).toBeVisible();
});
