import type { Page } from '@playwright/test';

import { addDailyMetrics, createAccount } from './support/database';
import { expect, runCron, test } from './support/fixtures';

// F2 — Review performance (RF-04, RF-05).

function kpi(page: Page, label: string) {
  return page.getByRole('button', { name: new RegExp(`^${label}: `) });
}

/** Instagram grew in the last 30 days; YouTube is flat and does not report reach. */
async function createTwoNetworks(): Promise<void> {
  const instagram = await createAccount({ platform: 'instagram', displayName: 'Café Luna' });
  await addDailyMetrics(instagram, 60, (daysBack) =>
    daysBack < 30
      ? { followers: 1000, impressions: 200, reach: 100, engagements: 10 }
      : { followers: 800, impressions: 100, reach: 100, engagements: 5 },
  );
  const youtube = await createAccount({ platform: 'youtube', displayName: 'Canal Luna' });
  await addDailyMetrics(youtube, 60, () => ({
    followers: 500,
    impressions: 50,
    reach: null,
    engagements: 5,
  }));
}

test('the scheduled sync fills the dashboard, and only with the right secret', async ({ page }) => {
  await createAccount({ displayName: 'Cuenta nueva', lastSyncedAt: null });
  await page.goto('/dashboard');
  await expect(kpi(page, 'Impresiones')).toContainText('No disponible');

  const rejected = await page.request.post('/api/cron/sync-metrics', {
    headers: { authorization: 'Bearer wrong-secret' },
  });
  expect(rejected.status()).toBe(401);
  await page.reload();
  await expect(kpi(page, 'Impresiones')).toContainText('No disponible');

  expect(await runCron(page)).toEqual({ processed: 1, succeeded: 1, skipped: 0, failed: 0 });
  await page.reload();
  for (const label of ['Seguidores', 'Impresiones', 'Alcance', 'Interacciones']) {
    await expect(kpi(page, label)).toContainText(/\d/);
    await expect(kpi(page, label)).not.toContainText('No disponible');
  }
  await expect(page.getByRole('img', { name: /^Impresiones por día/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Cuenta nueva/ })).toContainText(/\d\s%/);

  // Synced less than 6 hours ago: the next run leaves the account alone.
  expect(await runCron(page)).toEqual({ processed: 0, succeeded: 0, skipped: 0, failed: 0 });
});

test('KPIs add up every network and compare with the previous period', async ({ page }) => {
  await createTwoNetworks();
  await page.goto('/dashboard');

  await expect(page.getByRole('heading', { level: 1, name: 'Últimos 30 días' })).toBeVisible();
  await expect(kpi(page, 'Seguidores')).toContainText(/1,5\sk.*\+15,4\s%/);
  await expect(kpi(page, 'Impresiones')).toContainText(/7,5\sk.*\+66,7\s%/);
  await expect(kpi(page, 'Alcance')).toContainText(/3\sk.*0\s%/);
  await expect(kpi(page, 'Interacciones')).toContainText(/450.*\+50\s%/);
  // 450 interactions over 3.000 reach (Instagram) + 1.500 impressions (YouTube has no reach).
  await expect(page.getByRole('main')).toContainText(/Tasa de interacción: 10\s%/);
});

test('range and network filters change the figures and survive a reload', async ({ page }) => {
  await createTwoNetworks();
  await page.goto('/dashboard');

  await page.getByRole('link', { name: '7 días' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Últimos 7 días' })).toBeVisible();
  await expect(kpi(page, 'Interacciones')).toContainText('105');

  const youtube = page.getByRole('menuitemcheckbox', { name: 'YouTube' });
  await page.getByRole('button', { name: 'Redes: Todas las redes' }).click();
  await youtube.click();
  await expect(youtube).toBeChecked();
  await page.keyboard.press('Escape');

  // YouTube does not report reach: never shown as 0.
  await expect(kpi(page, 'Alcance')).toContainText('No disponible');
  await expect(kpi(page, 'Interacciones')).toContainText('35');
  await expect(page.getByRole('row', { name: /Canal Luna/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Café Luna/ })).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Últimos 7 días' })).toBeVisible();
  await expect(kpi(page, 'Interacciones')).toContainText('35');
});

test('picking a KPI switches the daily chart, which is also available as a table', async ({
  page,
}) => {
  await createTwoNetworks();
  await page.goto('/dashboard');
  await expect(
    page.getByRole('img', { name: /^Impresiones por día.*Total: 7\.500/ }),
  ).toBeVisible();

  await expect(async () => {
    await kpi(page, 'Interacciones').click();
    await expect(page.getByRole('img', { name: /^Interacciones por día.*Total: 450/ })).toBeVisible(
      { timeout: 2_000 },
    );
  }).toPass();

  await page.getByRole('button', { name: 'Ver como tabla' }).click();
  const table = page.getByRole('table', { name: 'Interacciones por día' });
  // Header and one row per day of the range.
  await expect(table.getByRole('row')).toHaveCount(31);
});

test('every network is drawn in its color and the estimated ones say so', async ({ page }) => {
  await createTwoNetworks();
  const tiktok = await createAccount({ platform: 'tiktok', displayName: 'TikTok Luna' });
  await addDailyMetrics(tiktok, 30, () => ({
    followers: 90,
    impressions: 20,
    reach: null,
    engagements: null,
  }));
  await page.goto('/dashboard');

  const chart = page.getByRole('img', { name: /^Impresiones por día/ });
  for (const platform of ['instagram', 'youtube', 'tiktok']) {
    await expect(chart.locator(`path[stroke="var(--platform-${platform})"]`)).not.toHaveCount(0);
  }
  const legend = page.getByRole('group', { name: 'Red destacada' });
  await expect(legend.getByRole('button')).toHaveText([
    'Instagram',
    'TikTok (estimado)',
    'YouTube',
  ]);
  // Followers come from the network itself.
  await expect(async () => {
    await kpi(page, 'Seguidores').click();
    await expect(legend.getByRole('button', { name: 'TikTok', exact: true })).toBeVisible({
      timeout: 2_000,
    });
  }).toPass();
});
