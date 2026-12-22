import type { Page } from '@playwright/test';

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
