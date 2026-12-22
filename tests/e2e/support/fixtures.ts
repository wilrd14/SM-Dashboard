import { expect, test as base, type Locator, type Page } from '@playwright/test';

import { resetDatabase } from './database';

export { expect };

/** Every test starts with an empty database. */
export const test = base.extend<{ emptyDatabase: null }>({
  emptyDatabase: [
    async ({}, run) => {
      await resetDatabase();
      await run(null);
    },
    { auto: true },
  ],
});

/** Clicks until `target` shows up: a click before React hydrates the page does nothing. */
export async function clickToOpen(trigger: Locator, target: Locator): Promise<void> {
  await expect(async () => {
    if (!(await target.isVisible())) await trigger.click({ timeout: 2_000 });
    await expect(target).toBeVisible({ timeout: 2_000 });
  }).toPass();
}

/** Card of an account on "Cuentas". */
export function accountCard(page: Page, displayName: string): Locator {
  return page.getByRole('article').filter({ hasText: displayName });
}

/** Opens the connect dialog and picks the mock network, which authorizes the account "demo". */
export async function connectDemoAccount(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'Conectar cuenta' });
  await clickToOpen(page.getByRole('button', { name: 'Conectar cuenta' }), dialog);
  await dialog.getByRole('link', { name: /Demo \(mock\)/ }).click();
}

/** Starts the OAuth flow and returns the URL the network would send the browser back to. */
export async function startMockAuthorization(page: Page, query = ''): Promise<URL> {
  const response = await page.request.get(`/api/connect/mock${query}`, { maxRedirects: 0 });
  expect(response.status()).toBe(302);
  return new URL(response.headers().location ?? '');
}

/** Fires the scheduled sync the way the external scheduler does. */
export async function runCron(page: Page): Promise<unknown> {
  const response = await page.request.post('/api/cron/sync-metrics', {
    headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
  });
  expect(response.status()).toBe(200);
  return response.json();
}
