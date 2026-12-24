import { expect, test } from './support/fixtures';

// The e2e server runs with AUTH_MODE=local (see playwright.config.ts), so no Access token is needed.

test('the app opens on the dashboard without a login screen', async ({ page }) => {
  const response = await page.goto('/dashboard');

  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
});

test('there is no login or register page any more', async ({ page }) => {
  expect((await page.goto('/login'))?.status()).toBe(404);
  expect((await page.goto('/register'))?.status()).toBe(404);
});

test('the user menu offers "Cerrar sesión", which goes back to the dashboard locally', async ({
  page,
}) => {
  await page.goto('/accounts');
  await page.getByRole('button', { name: 'Menú de usuario' }).click();
  const signOut = page.getByRole('menuitem', { name: 'Cerrar sesión' });
  await expect(signOut).toHaveAttribute('href', '/api/auth/logout');

  await signOut.click();
  await expect(page).toHaveURL(/\/dashboard$/);
});
