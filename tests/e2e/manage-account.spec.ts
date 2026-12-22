import type { Locator, Page } from '@playwright/test';

import { addDailyMetrics, addPosts, createAccount, daysAgo, sql } from './support/database';
import { accountCard, clickToOpen, expect, test } from './support/fixtures';

// Disconnect (RF-03) and manual sync (RF-04) from the account card.

async function openDisconnectDialog(page: Page, name: string): Promise<Locator> {
  const option = page.getByRole('menuitem', { name: 'Desconectar' });
  await clickToOpen(page.getByRole('button', { name: `Acciones de ${name}` }), option);
  await option.click();
  return page.getByRole('dialog', { name: `¿Desconectar ${name}?` });
}

test('disconnecting asks first, then removes the account and its data', async ({ page }) => {
  const account = await createAccount({ displayName: 'Café Luna' });
  await createAccount({ handle: 'otra', displayName: 'Cuenta que se queda' });
  await addDailyMetrics(account, 5, () => ({
    followers: 1,
    impressions: 1,
    reach: 1,
    engagements: 1,
  }));
  await addPosts(account, [
    { caption: 'Post de Café Luna', publishedAt: daysAgo(1), reach: 100, engagements: 5 },
  ]);
  await page.goto('/accounts');

  const dialog = await openDisconnectDialog(page, 'Café Luna');
  await expect(dialog).toContainText('Se borrarán sus métricas y su historial de publicaciones.');
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(dialog).toBeHidden();
  await expect(accountCard(page, 'Café Luna')).toBeVisible();

  await openDisconnectDialog(page, 'Café Luna');
  await dialog.getByRole('button', { name: 'Desconectar' }).click();
  await expect(page.getByText('Cuenta desconectada.')).toBeVisible();
  await expect(accountCard(page, 'Café Luna')).toHaveCount(0);
  await expect(accountCard(page, 'Cuenta que se queda')).toBeVisible();

  await page.goto('/posts');
  await expect(page.getByText(/^Aún no hay publicaciones sincronizadas\./)).toBeVisible();
  // The tokens lived in the account row; the metrics are not visible anywhere any more.
  const [left] = await sql`
    select (select count(*)::int from social_account where id = ${account}) as accounts,
           (select count(*)::int from account_metric_daily where social_account_id = ${account}) as days`;
  expect(left).toEqual({ accounts: 0, days: 0 });
});

test('"Sincronizar ahora" syncs the account and then waits 5 minutes', async ({ page }) => {
  await createAccount({ displayName: 'Café Luna', lastSyncedAt: null });
  await page.goto('/accounts');
  const card = accountCard(page, 'Café Luna');
  await expect(card).toContainText('Sin sincronizar');

  const syncNow = card.getByRole('button', { name: 'Sincronizar ahora' });
  let syncRequests = 0;
  page.on('request', (request) => {
    if (request.headers()['next-action']) syncRequests += 1;
  });
  // A click before React hydrates the page does nothing: repeat it only until a sync is requested.
  await expect(async () => {
    if (syncRequests === 0) await syncNow.click({ timeout: 2_000 });
    await expect.poll(() => syncRequests, { timeout: 2_000 }).toBeGreaterThan(0);
  }).toPass();
  await expect(card).toContainText('Sincronizada hace');
  expect(syncRequests).toBe(1);
  await expect(syncNow).toBeDisabled();
  await expect(card).toContainText('Disponible en 5 min');
});
