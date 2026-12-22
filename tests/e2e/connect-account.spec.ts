import {
  accountCard,
  connectDemoAccount,
  expect,
  startMockAuthorization,
  test,
} from './support/fixtures';

// F1 — Connect an account (RF-02).

test('from the empty dashboard, the owner connects an account and sees it as active', async ({
  page,
}) => {
  await page.goto('/dashboard');
  await expect(page.getByText('Aún no hay cuentas conectadas').first()).toBeVisible();

  await page.getByRole('main').getByRole('link', { name: 'Conectar cuenta' }).click();
  await expect(page).toHaveURL(/\/accounts$/);
  await connectDemoAccount(page);

  await expect(page.getByText(/^Cuenta conectada\./)).toBeVisible();
  const card = accountCard(page, 'Cuenta mock demo');
  await expect(card.getByText('Activa')).toBeVisible();
  await expect(card.getByText('@demo')).toBeVisible();
  // The first sync already ran.
  await expect(card.getByText(/^Sincronizada hace/)).toBeVisible();
  await expect(page).toHaveURL(/\/accounts$/);
});

test('connecting the same account twice updates it instead of duplicating it', async ({ page }) => {
  await page.goto('/accounts');
  await connectDemoAccount(page);
  await expect(accountCard(page, 'Cuenta mock demo')).toHaveCount(1);

  await page.goto('/accounts');
  await connectDemoAccount(page);
  await expect(page.getByText(/^Cuenta conectada\./)).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(1);
});

test('cancelling on the network shows an error and creates nothing', async ({ page }) => {
  const callback = await startMockAuthorization(page);
  callback.searchParams.delete('code');
  callback.searchParams.set('error', 'access_denied');
  await page.goto(callback.toString());

  await expect(page.getByText('Cancelaste la conexión en la red social.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Aún no hay cuentas conectadas' })).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(0);
});

test('a callback with another state is rejected and creates nothing', async ({ page }) => {
  const callback = await startMockAuthorization(page);
  callback.searchParams.set('state', 'forged-state');
  await page.goto(callback.toString());

  await expect(page.getByText(/^La autorización caducó o no fue válida\./)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Aún no hay cuentas conectadas' })).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(0);
});
