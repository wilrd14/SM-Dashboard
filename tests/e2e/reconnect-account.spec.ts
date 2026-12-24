import { createAccount, sql } from './support/database';
import {
  accountCard,
  clickToOpen,
  expect,
  runCron,
  startMockAuthorization,
  test,
} from './support/fixtures';

// Connection status and reconnection (RF-13).

test('a revoked account asks to reconnect, notifies once and works again after it', async ({
  page,
}) => {
  await createAccount({
    displayName: 'Cuenta mock demo',
    accessToken: 'revoked-fail-auth',
    lastSyncedAt: null,
  });
  expect(await runCron(page)).toEqual({ processed: 1, succeeded: 0, skipped: 0, failed: 1 });
  // It stops syncing, so there is no second notification either.
  expect(await runCron(page)).toEqual({ processed: 0, succeeded: 0, skipped: 0, failed: 0 });

  await page.goto('/dashboard');
  await expect(
    page.getByText(
      'Demo (mock) · demo necesita que vuelvas a conectarla para seguir sincronizando.',
    ),
  ).toBeVisible();
  const notifications = page.getByRole('dialog', { name: 'Notificaciones' });
  await clickToOpen(
    page.getByRole('button', { name: 'Notificaciones, 1 sin leer' }),
    notifications,
  );
  await notifications
    .getByRole('link', { name: /La cuenta demo de Demo \(mock\) requiere reconexión\./ })
    .click();

  await expect(page).toHaveURL(/\/accounts$/);
  const card = accountCard(page, 'Cuenta mock demo');
  await expect(card.getByText('Requiere reconexión')).toBeVisible();
  await card.getByRole('link', { name: 'Reconectar' }).click();

  await expect(page.getByText(/^Cuenta conectada\./)).toBeVisible();
  await expect(card.getByText('Activa')).toBeVisible();
  await expect(card.getByText(/^Sincronizada hace/)).toBeVisible();
  await expect(card.getByRole('link', { name: 'Reconectar' })).toHaveCount(0);
  await expect(page.getByRole('article')).toHaveCount(1);
});

test('an account the network rejects from the start is saved as needing to reconnect', async ({
  page,
}) => {
  const callback = await startMockAuthorization(page);
  callback.searchParams.set('code', 'mock-fail-auth');
  await page.goto(callback.toString());

  const card = accountCard(page, 'Cuenta mock fail-auth');
  await expect(card.getByText('Requiere reconexión')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Notificaciones, 1 sin leer' })).toBeVisible();
});

test('reconnecting with a different account changes nothing', async ({ page }) => {
  const account = await createAccount({ displayName: 'Cuenta original' });
  await sql`update social_account set status = 'needs_reauth' where id = ${account}`;

  const callback = await startMockAuthorization(page, `?accountId=${account}`);
  callback.searchParams.set('code', 'mock-otra');
  await page.goto(callback.toString());

  await expect(page.getByText(/^Autorizaste una cuenta distinta/)).toBeVisible();
  await expect(accountCard(page, 'Cuenta original')).toContainText('Requiere reconexión');
  await expect(page.getByRole('article')).toHaveCount(1);
});

test('a temporary failure notifies the owner but keeps the account active', async ({ page }) => {
  await createAccount({
    displayName: 'Cuenta inestable',
    accessToken: 'fail-temp',
    lastSyncedAt: null,
  });
  await createAccount({ handle: 'sana', displayName: 'Cuenta sana', lastSyncedAt: null });
  // One failing account does not stop the other one.
  expect(await runCron(page)).toEqual({ processed: 2, succeeded: 1, skipped: 0, failed: 1 });

  await page.goto('/accounts');
  await expect(accountCard(page, 'Cuenta sana')).toContainText('Sincronizada hace');
  await expect(accountCard(page, 'Cuenta inestable')).toContainText('Activa');
  await expect(accountCard(page, 'Cuenta inestable')).toContainText('Sin sincronizar');
  const notifications = page.getByRole('dialog', { name: 'Notificaciones' });
  await clickToOpen(
    page.getByRole('button', { name: 'Notificaciones, 1 sin leer' }),
    notifications,
  );
  await expect(notifications).toContainText('No se pudieron sincronizar las métricas de demo');
});
