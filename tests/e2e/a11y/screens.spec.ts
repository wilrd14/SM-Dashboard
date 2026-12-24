import type { Page } from '@playwright/test';

import { audit, seedDemoData, THEMES, useTheme } from '../support/audit';
import { createAccount } from '../support/database';
import { accountCard, clickToOpen, expect, test } from '../support/fixtures';

// Accessibility and responsive audit of every screen (RNF-03, RNF-04, RNF-10; Brief §3 and §7).
// One visit per screen and theme; the screenshots stay in Playwright's output folder.

const MOBILE = [360];

const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });

/** Animations would be caught half way, with colors that nobody reads. */
test.use({ contextOptions: { reducedMotion: 'reduce' } });

async function closeOverlay(page: Page, role: 'dialog' | 'menu'): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.getByRole(role)).toHaveCount(0);
}

for (const theme of THEMES) {
  test.describe(`${theme} theme`, () => {
    test.beforeEach(({ page, baseURL }) => useTheme(page, baseURL, theme));

    test('dashboard with data and everything that opens on it', async ({ page }, testInfo) => {
      await seedDemoData();
      await page.goto('/dashboard');
      await expect(page.getByRole('img', { name: /^Impresiones por día/ })).toBeVisible();
      await expect(page.locator('html')).toHaveClass(
        theme === 'dark' ? /\bdark\b/ : /^(?!.*\bdark\b)/,
      );

      const table = page.getByRole('table', { name: 'Impresiones por día' });
      await clickToOpen(page.getByRole('button', { name: 'Ver como tabla' }), table);
      await audit(page, testInfo, 'dashboard');

      const menu = page.getByRole('menu');
      await clickToOpen(page.getByRole('button', { name: /^Redes:/ }), menu);
      await page.keyboard.press('ArrowDown');
      await audit(page, testInfo, 'network-filter');
      await closeOverlay(page, 'menu');

      await clickToOpen(page.getByRole('button', { name: 'Más' }), menu);
      await page.keyboard.press('ArrowDown');
      await audit(page, testInfo, 'more-menu', { widths: MOBILE });
      await closeOverlay(page, 'menu');

      await clickToOpen(page.getByRole('button', { name: 'Menú de usuario' }), menu);
      await page.keyboard.press('ArrowDown');
      await audit(page, testInfo, 'user-menu');
      await closeOverlay(page, 'menu');

      const panel = page.getByRole('dialog', { name: 'Notificaciones' });
      await clickToOpen(page.getByRole('button', { name: /^Notificaciones/ }), panel);
      await audit(page, testInfo, 'notifications');
      await closeOverlay(page, 'dialog');

      const definition = page.getByRole('tooltip');
      const whatIsReach = page.getByRole('button', { name: 'Qué es Alcance' });
      await audit(page, testInfo, 'kpi-tooltip', {
        beforeEach: async () => {
          await whatIsReach.blur();
          await whatIsReach.focus();
          await expect(definition).toHaveCount(1);
        },
      });
      const syncStatus = page.getByRole('button', { name: /^Estado de sincronización/ });
      await audit(page, testInfo, 'sync-tooltip', {
        beforeEach: async () => {
          await syncStatus.blur();
          await syncStatus.focus();
          await expect(definition).toHaveText(/^Cuentas con avisos:/);
        },
      });
    });

    test('dashboard without accounts, and no notifications', async ({ page }, testInfo) => {
      await page.goto('/dashboard');
      await expect(heading(page, 'Aún no hay cuentas conectadas')).toBeVisible();
      await audit(page, testInfo, 'dashboard-empty');

      const panel = page.getByRole('dialog', { name: 'Notificaciones' });
      await clickToOpen(page.getByRole('button', { name: 'Notificaciones' }), panel);
      await audit(page, testInfo, 'notifications-empty');
    });

    test('accounts, their menu, dialogs and notices', async ({ page }, testInfo) => {
      await seedDemoData();
      // An error notice, as after a failed connection; it stays while the pointer is over it.
      await page.goto('/accounts?error=no_accounts');
      const notice = page.locator('[data-sonner-toast]');
      await audit(page, testInfo, 'accounts-notice', {
        beforeEach: async () => {
          await notice.hover();
        },
      });
      await page.mouse.move(0, 0);
      await expect(notice).toHaveCount(0);
      await expect(page.getByRole('article')).toHaveCount(6);
      await audit(page, testInfo, 'accounts');

      const connect = page.getByRole('dialog', { name: 'Conectar cuenta' });
      await clickToOpen(page.getByRole('button', { name: 'Conectar cuenta' }), connect);
      await audit(page, testInfo, 'connect-dialog');
      await closeOverlay(page, 'dialog');

      const disconnect = page.getByRole('menuitem', { name: 'Desconectar' });
      const actions = accountCard(page, 'Café Luna Santo Domingo').getByRole('button', {
        name: /^Acciones de/,
      });
      await clickToOpen(actions, disconnect);
      await page.keyboard.press('ArrowDown');
      await audit(page, testInfo, 'account-menu');
      await disconnect.click();
      await expect(page.getByRole('dialog', { name: /^¿Desconectar/ })).toBeVisible();
      await audit(page, testInfo, 'disconnect-dialog');
    });

    test('accounts without accounts', async ({ page }, testInfo) => {
      await page.goto('/accounts');
      await expect(heading(page, 'Aún no hay cuentas conectadas')).toBeVisible();
      await audit(page, testInfo, 'accounts-empty');
    });

    test('account detail', async ({ page }, testInfo) => {
      const { healthy } = await seedDemoData();
      await page.goto(`/accounts/${healthy}`);
      await expect(page.getByRole('img', { name: /^Interacciones por día/ })).toBeVisible();
      await audit(page, testInfo, 'account-detail');
    });

    test('account detail without data', async ({ page }, testInfo) => {
      const account = await createAccount({ platform: 'linkedin', lastSyncedAt: null });
      await page.goto(`/accounts/${account}`);
      await expect(heading(page, 'Sin publicaciones en este periodo')).toBeVisible();
      await audit(page, testInfo, 'account-detail-empty');
    });

    test('posts', async ({ page }, testInfo) => {
      await seedDemoData();
      await page.goto('/posts');
      await expect(page.getByRole('table')).toBeVisible();
      await audit(page, testInfo, 'posts');
    });

    test('posts without posts', async ({ page }, testInfo) => {
      await page.goto('/posts');
      await expect(page.getByText(/^Aún no hay publicaciones sincronizadas\./)).toBeVisible();
      await audit(page, testInfo, 'posts-empty');
    });

    test('posts that no filter matches', async ({ page }, testInfo) => {
      await seedDemoData();
      await page.goto('/posts?platforms=linkedin');
      await expect(heading(page, 'Ninguna publicación coincide con estos filtros.')).toBeVisible();
      await audit(page, testInfo, 'posts-filtered-empty');
    });

    test('settings', async ({ page }, testInfo) => {
      await createAccount();
      await page.goto('/settings');
      await expect(page.getByRole('radio', { name: 'Oscuro' })).toBeVisible();
      await audit(page, testInfo, 'settings');

      const noResults = page.getByText('Ninguna zona horaria coincide con tu búsqueda.');
      await expect(async () => {
        await page.getByRole('searchbox', { name: 'Buscar zona horaria' }).fill('atlántida');
        await expect(noResults).toBeVisible({ timeout: 2_000 });
      }).toPass();
      await audit(page, testInfo, 'settings-no-results');
    });

    test('account not found', async ({ page }, testInfo) => {
      await page.goto('/accounts/not-an-id');
      await expect(heading(page, 'No encontramos esta cuenta')).toBeVisible();
      await audit(page, testInfo, 'account-not-found');
    });

    test('unknown address', async ({ page }, testInfo) => {
      expect((await page.goto('/no-existe'))?.status()).toBe(404);
      await audit(page, testInfo, 'not-found');
    });
  });
}
