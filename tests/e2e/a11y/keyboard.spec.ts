import type { Locator, Page } from '@playwright/test';

import { expectFocusRing, seedDemoData, tabTo } from '../support/audit';
import { accountCard, expect, test } from '../support/fixtures';

// Keyboard journeys (RNF-03, Brief §9). `tabTo` only moves forward, so they also check that the
// focus follows the visual order. No test here may use the mouse.

const kpi = (page: Page, label: string) =>
  page.getByRole('button', { name: new RegExp(`^${label}: `) });
const chart = (page: Page, metric: string) =>
  page.getByRole('img', { name: new RegExp(`^${metric} por día`) });

/** A key pressed before React hydrates the page does nothing: repeats it until `done` passes. */
async function pressUntil(page: Page, key: string, done: () => Promise<void>): Promise<void> {
  await expect(async () => {
    await page.keyboard.press(key);
    await done();
  }).toPass();
}

test('dashboard: skip link, range, networks, KPI strip, legend and table', async ({
  page,
  browserName,
}) => {
  await seedDemoData();
  await page.goto('/dashboard');
  await expect(chart(page, 'Impresiones')).toBeVisible();

  // Playwright's WebKit on Windows never stops at links, whatever the page does.
  if (browserName !== 'webkit') {
    await tabTo(page, page.getByRole('link', { name: 'Saltar al contenido' }), 1);
    await page.keyboard.press('Enter');
    await expect(page.locator('#main-content')).toBeFocused();

    await tabTo(page, page.getByRole('link', { name: '7 días' }), 1);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Últimos 7 días' })).toBeVisible();
  }

  const filter = page.getByRole('button', { name: /^Redes:/ });
  const menu = page.getByRole('menu');
  await tabTo(page, filter, 4);
  await pressUntil(page, 'Enter', () => expect(menu).toBeVisible({ timeout: 2_000 }));
  const youtube = page.getByRole('menuitemcheckbox', { name: 'YouTube' });
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Tab');
  await expect(menu.locator(':focus')).toHaveCount(1);
  await page.keyboard.press('End');
  await expect(youtube).toBeFocused();
  await page.keyboard.press('Space');
  await expect(youtube).toBeChecked();
  await page.keyboard.press('Home');
  const instagram = page.getByRole('menuitemcheckbox', { name: 'Instagram' });
  await expect(instagram).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(instagram).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(filter).toHaveAccessibleName(/2 redes/);
  // The filter answers at once; the legend changes with the URL.
  await expect(page).toHaveURL(/platforms=instagram,youtube$/);
  await expectFocusRing(filter);

  await tabTo(page, kpi(page, 'Interacciones'), 12);
  await page.keyboard.press('Space');
  await expect(kpi(page, 'Interacciones')).toHaveAttribute('aria-pressed', 'true');
  await expect(chart(page, 'Interacciones')).toBeVisible();

  const legend = page.getByRole('group', { name: 'Red destacada' });
  const unpressed = legend.getByRole('button', { pressed: false });
  const other = legend.getByRole('button', { name: (await unpressed.textContent()) ?? '' });
  await tabTo(page, other, 6);
  await page.keyboard.press('Enter');
  await expect(other).toHaveAttribute('aria-pressed', 'true');

  await tabTo(page, page.getByRole('button', { name: 'Ver como tabla' }), 3);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('table', { name: 'Interacciones por día' })).toBeVisible();
});

/** Opens the disconnect dialog of "Canal Luna" from its menu, which already has the focus. */
async function openDisconnectDialog(page: Page): Promise<Locator> {
  await pressUntil(page, 'Enter', () =>
    expect(page.getByRole('menu')).toBeVisible({ timeout: 2_000 }),
  );
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: 'Desconectar' })).toBeFocused();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: '¿Desconectar Canal Luna?' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('disconnect dialog: opens, traps the focus, closes with Escape and confirms', async ({
  page,
}) => {
  await seedDemoData();
  await page.goto('/accounts');
  const card = accountCard(page, 'Canal Luna');
  const actions = card.getByRole('button', { name: 'Acciones de Canal Luna' });

  await tabTo(page, actions, 40);
  const dialog = await openDisconnectDialog(page);
  const cancel = dialog.getByRole('button', { name: 'Cancelar' });
  const confirm = dialog.getByRole('button', { name: 'Desconectar' });
  await expectFocusRing(cancel);
  for (const stop of [confirm, dialog.getByRole('button', { name: 'Cerrar' }), cancel]) {
    await page.keyboard.press('Tab');
    await expectFocusRing(stop);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(card).toBeVisible();

  await expect(actions).toBeFocused();
  await openDisconnectDialog(page);
  await tabTo(page, confirm, 1);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Cuenta desconectada.')).toBeVisible();
  await expect(card).toHaveCount(0);
  await expect(page.getByRole('article')).toHaveCount(5);
  // The menu button is gone with its card: the focus waits at the start of the content.
  await expect(page.locator('#main-content')).toBeFocused();
});

test('closing the disconnect dialog gives the focus back to the menu button', async ({ page }) => {
  await seedDemoData();
  await page.goto('/accounts');
  const actions = page.getByRole('button', { name: 'Acciones de Canal Luna' });
  await tabTo(page, actions, 40);
  const dialog = await openDisconnectDialog(page);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expectFocusRing(actions);

  await openDisconnectDialog(page);
  await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expectFocusRing(actions);
});
