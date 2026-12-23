import type { Locator, Page } from '@playwright/test';

import { seedDemoData } from '../support/audit';
import { createAccount } from '../support/database';
import { accountCard, clickToOpen, expect, test } from '../support/fixtures';

// What a finger and a small screen need at 360 px (Brief §8 and §9).

test.use({ viewport: { width: 360, height: 740 }, contextOptions: { reducedMotion: 'reduce' } });

const TOUCH_TARGET = 44;

/** Size of the area around `target` where a press reaches it and no other control. */
async function touchArea(target: Locator): Promise<{ width: number; height: number }> {
  return target.evaluate((element) => {
    element.scrollIntoView({ block: 'center' });
    const box = element.getBoundingClientRect();
    // A long text can be cut by its cell, so its middle may be out of sight.
    const x = box.left + Math.min(box.width / 2, 22);
    const y = box.top + box.height / 2;
    const reaches = (left: number, top: number) => {
      const hit = document.elementFromPoint(left, top);
      return hit !== null && (element.contains(hit) || hit.closest('label')?.control === element);
    };
    const reach = (stepX: number, stepY: number) => {
      let steps = 0;
      while (steps < 400 && reaches(x + stepX * steps, y + stepY * steps)) steps += 1;
      return steps;
    };
    // The starting point is counted in both directions.
    return { width: reach(-1, 0) + reach(1, 0) - 1, height: reach(0, -1) + reach(0, 1) - 1 };
  });
}

async function expectTouchTargets(targets: Record<string, Locator>): Promise<void> {
  for (const [name, target] of Object.entries(targets)) {
    await expect(target, name).toBeVisible();
    const { width, height } = await touchArea(target);
    // Counting whole pixels from a fractional position can miss one.
    expect.soft(width, `${name}: width`).toBeGreaterThanOrEqual(TOUCH_TARGET - 1);
    expect.soft(height, `${name}: height`).toBeGreaterThanOrEqual(TOUCH_TARGET - 1);
  }
}

test('dashboard controls have a 44 px touch area', async ({ page }) => {
  await seedDemoData();
  await page.goto('/dashboard');
  const button = (name: string | RegExp) => page.getByRole('button', { name });
  await expectTouchTargets({
    '7 days': page.getByRole('link', { name: '7 días' }),
    '30 days': page.getByRole('link', { name: '30 días' }),
    '90 days': page.getByRole('link', { name: '90 días' }),
    networks: button(/^Redes:/),
    export: page.getByRole('link', { name: 'Exportar CSV' }),
    'what is followers': button('Qué es Seguidores'),
    'what is impressions': button('Qué es Impresiones'),
    'what is reach': button('Qué es Alcance'),
    'what is engagements': button('Qué es Interacciones'),
    'what is rate': button('Qué es Tasa de interacción'),
    'followers metric': button(/^Seguidores: /),
    'engagements metric': button(/^Interacciones: /),
  });
});

test('account, dialog, posts and settings controls have a 44 px touch area', async ({ page }) => {
  await seedDemoData();
  await page.goto('/accounts');
  const card = accountCard(page, 'Canal Luna');
  const actions = card.getByRole('button', { name: /^Acciones de/ });
  await expectTouchTargets({
    'account name': card.getByRole('link', { name: 'Canal Luna' }),
    actions,
    sync: card.getByRole('button', { name: 'Sincronizar ahora' }),
  });
  const disconnect = page.getByRole('menuitem', { name: 'Desconectar' });
  await clickToOpen(actions, disconnect);
  await expectTouchTargets({
    'account detail option': page.getByRole('menuitem', { name: 'Ver detalle' }),
    'reconnect option': page.getByRole('menuitem', { name: 'Reconectar' }),
    'disconnect option': disconnect,
  });
  await disconnect.click();
  const dialog = page.getByRole('dialog');
  await expectTouchTargets({
    cancel: dialog.getByRole('button', { name: 'Cancelar' }),
    confirm: dialog.getByRole('button', { name: 'Desconectar' }),
    close: dialog.getByRole('button', { name: 'Cerrar' }),
  });

  await page.goto('/accounts/not-an-id');
  const settings = page.getByRole('menuitem', { name: 'Ajustes' });
  await clickToOpen(page.getByRole('button', { name: /menú de usuario/i }), settings);
  await expectTouchTargets({
    'settings option': settings,
    'sign out option': page.getByRole('menuitem', { name: 'Cerrar sesión' }),
  });
  await page.keyboard.press('Escape');
  await expectTouchTargets({ back: page.getByRole('link', { name: 'Volver a cuentas' }) });

  await page.goto('/posts');
  const row = page.getByRole('row').nth(1);
  await expectTouchTargets({
    'post date': row.getByRole('link', { name: /^Publicado el/ }),
    'post excerpt': row.getByRole('link').nth(1),
    'next post date': page
      .getByRole('row')
      .nth(2)
      .getByRole('link', { name: /^Publicado el/ }),
  });

  await page.goto('/settings');
  await expectTouchTargets({ 'time zone search': page.getByRole('searchbox') });
});

test('the bottom bar never covers the element with the focus', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', "Playwright's WebKit on Windows never stops at links");
  await seedDemoData();
  await page.goto('/accounts');
  await expect(page.getByRole('article')).toHaveCount(6);
  const bar = page.getByRole('navigation', { name: 'Navegación inferior' });
  const barTop = (await bar.boundingBox())?.y ?? 0;

  const bottoms: number[] = [];
  for (let presses = 0; presses < 40; presses += 1) {
    await page.keyboard.press('Tab');
    const focused = page.locator('main :focus');
    if ((await focused.count()) === 0) {
      if (bottoms.length > 0) break;
      continue;
    }
    bottoms.push(await focused.evaluate((element) => element.getBoundingClientRect().bottom));
  }
  expect(bottoms.length).toBeGreaterThan(12);
  // 4 px more for the focus ring.
  expect(Math.max(...bottoms) + 4).toBeLessThanOrEqual(barTop);
});

test('the name of the app fits in the top bar next to the longest sync times', async ({ page }) => {
  const account = { displayName: 'Café Luna', lastSyncedAt: new Date() };
  await createAccount(account);
  await page.goto('/dashboard');
  const name = page.getByRole('banner').getByText('SM-Dashboard');
  await expect(page.getByRole('banner')).toContainText('hace un momento');
  await expect(name).toBeVisible();
  expect(await name.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  // The time takes a second line to make room: in one line it would not fit.
  const time = page.getByRole('button', { name: /^Estado de sincronización/ }).locator('> span');
  const lines = await time
    .last()
    .evaluate((element) => element.clientHeight / parseFloat(getComputedStyle(element).lineHeight));
  expect(lines).toBe(2);
});

async function expectAboveBar(page: Page, notice: Locator): Promise<void> {
  const bar = await page
    .getByRole('navigation', { name: 'Navegación inferior' })
    .evaluate((element) => element.getBoundingClientRect().top);
  await expect
    .poll(() => notice.evaluate((element) => element.getBoundingClientRect().bottom))
    .toBeLessThan(bar);
}

test('an error notice is an alert, in a Spanish region, above the bottom bar', async ({ page }) => {
  await page.goto('/accounts?error=no_accounts');
  const notices = page.getByRole('region', { name: /^Avisos/ });
  await expect(notices.getByRole('alert')).toHaveText(/^La red no autorizó ninguna cuenta\./);
  const notice = page.locator('[data-sonner-toast]');
  await notice.hover();
  await expectAboveBar(page, notice);
  // The bar is there up to 767 px, where the library already uses its desktop position.
  await page.setViewportSize({ width: 760, height: 740 });
  await notice.hover();
  await expectAboveBar(page, notice);
});
