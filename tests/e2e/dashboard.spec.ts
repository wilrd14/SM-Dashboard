import type { Page } from '@playwright/test';

import { addDailyMetrics, createAccount } from './support/database';
import { clickToOpen, expect, runCron, test } from './support/fixtures';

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

const DASHBOARD_DATA = /\/dashboard\?.*_rsc=/;

/** Slow answers, so the next press lands before the URL has changed. */
async function slowDown(page: Page): Promise<void> {
  await page.route(DASHBOARD_DATA, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    await route.continue();
  });
}

test('networks picked in a row are all kept, and the URL still rules', async ({ page }) => {
  for (const platform of ['instagram', 'facebook', 'youtube']) await createAccount({ platform });
  await page.goto('/dashboard?range=7');
  const option = (name: string) => page.getByRole('menuitemcheckbox', { name });
  await clickToOpen(page.getByRole('button', { name: /^Redes:/ }), option('Instagram'));

  await slowDown(page);
  await option('Instagram').click();
  await option('Facebook').click();
  await option('YouTube').click();
  await option('Facebook').click();
  await expect(page).toHaveURL('/dashboard?range=7&platforms=instagram,youtube');
  // Waits for the answers still held back, which cannot go on once their route is gone.
  await page.unrouteAll({ behavior: 'wait' });
  await expect(option('Instagram')).toBeChecked();
  await expect(option('Facebook')).not.toBeChecked();
  await expect(option('YouTube')).toBeChecked();
  await page.keyboard.press('Escape');

  await page.getByRole('link', { name: '90 días' }).click();
  await expect(page).toHaveURL('/dashboard?range=90&platforms=instagram,youtube');
  const filter = page.getByRole('button', { name: /^Redes:/ });
  await expect(filter).toHaveAccessibleName('Redes: 2 redes');
  await clickToOpen(filter, option('YouTube'));
  await option('YouTube').click();
  await expect(page).toHaveURL('/dashboard?range=90&platforms=instagram');
  await page.keyboard.press('Escape');

  await page.goBack();
  await expect(page).toHaveURL('/dashboard?range=90&platforms=instagram,youtube');
  await expect(filter).toHaveAccessibleName('Redes: 2 redes');
});

test('range, networks and export agree while the URL is still changing', async ({ page }) => {
  for (const platform of ['instagram', 'facebook']) await createAccount({ platform });
  await page.goto('/dashboard?range=7');
  const filter = page.getByRole('button', { name: /^Redes:/ });
  const option = (name: string) => page.getByRole('menuitemcheckbox', { name });
  const range = (days: number) => page.getByRole('link', { name: `${days} días` });
  const exported = async () => {
    // By its text: an open menu hides the page from the roles.
    const href = await page.locator('a', { hasText: 'Exportar CSV' }).getAttribute('href');
    const query = new URL(href ?? '', page.url()).searchParams;
    const days = Date.parse(query.get('to') ?? '') - Date.parse(query.get('from') ?? '');
    return { days: days / 86_400_000 + 1, platforms: query.get('platforms') };
  };
  await clickToOpen(filter, option('Instagram'));
  await slowDown(page);

  await option('Instagram').click();
  await option('Facebook').click();
  await page.keyboard.press('Escape');
  const pending = { url: page.url(), exported: await exported() };
  await range(90).click();
  expect(pending.url).toMatch(/\/dashboard\?range=7$/);
  expect.soft(pending.exported).toEqual({ days: 7, platforms: 'instagram,facebook' });
  await expect(page).toHaveURL('/dashboard?range=90&platforms=instagram,facebook');
  await expect(page.getByRole('heading', { level: 1, name: 'Últimos 90 días' })).toBeVisible();

  await range(30).click();
  await filter.click();
  await option('Facebook').click();
  expect(page.url()).toMatch(/range=90&platforms=instagram,facebook$/);
  expect(await exported()).toEqual({ days: 30, platforms: 'instagram' });
  await expect(page).toHaveURL('/dashboard?range=30&platforms=instagram');
  await page.keyboard.press('Escape');

  await page.goBack();
  await expect(page).toHaveURL('/dashboard?range=90&platforms=instagram,facebook');
  await expect(range(90)).toHaveAttribute('aria-current', 'true');
  await expect(filter).toHaveAccessibleName('Redes: 2 redes');
  expect(await exported()).toEqual({ days: 90, platforms: 'instagram,facebook' });
  await page.goForward();
  await expect(page).toHaveURL('/dashboard?range=30&platforms=instagram');
  await expect(range(30)).toHaveAttribute('aria-current', 'true');
  await expect(filter).toHaveAccessibleName('Redes: 1 red');
});

test('after a failed request the filters show what the URL says', async ({ page }) => {
  await createAccount({ platform: 'instagram' });
  await page.goto('/dashboard?range=7');
  const filter = page.getByRole('button', { name: /^Redes:/ });
  const instagram = page.getByRole('menuitemcheckbox', { name: 'Instagram' });
  await clickToOpen(filter, instagram);
  await page.route(DASHBOARD_DATA, (route) => route.abort());
  const reloaded = page.waitForEvent('load');
  await instagram.click();
  await reloaded;

  const chosen = new URL(page.url()).searchParams.get('platforms') !== null;
  await expect(filter).toHaveAccessibleName(chosen ? 'Redes: 1 red' : 'Redes: Todas las redes');
});

test('a range opens in another tab without moving this one', async ({ page, context }) => {
  await createAccount();
  await page.goto('/dashboard?range=7&platforms=instagram');
  const link = page.getByRole('link', { name: '90 días' });
  await expect(link).toHaveAttribute('href', '/dashboard?range=90&platforms=instagram');
  const opened = context.waitForEvent('page');
  await link.click({ modifiers: ['ControlOrMeta'] });
  await expect(await opened).toHaveURL('/dashboard?range=90&platforms=instagram');
  await expect(page).toHaveURL('/dashboard?range=7&platforms=instagram');
  await expect(page.getByRole('link', { name: '7 días' })).toHaveAttribute('aria-current', 'true');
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
