import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type TestInfo } from '@playwright/test';

const PASSWORD = 'password-e2e-123';

function uniqueEmail(testInfo: TestInfo): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `e2e-${testInfo.project.name}-${Date.now()}-${random}@example.com`;
}

async function fillCredentials(page: Page, email: string, password: string) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Contraseña').fill(password);
}

async function register(page: Page, email: string) {
  await page.goto('/register');
  await fillCredentials(page, email, PASSWORD);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
}

async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Menú de usuario' }).click();
  await page.getByRole('menuitem', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL(/\/login$/);
}

test.describe('register', () => {
  test('creates the account and opens the dashboard', async ({ page }, testInfo) => {
    await register(page, uniqueEmail(testInfo));

    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 15_000 });
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  });

  test('shows "Ese email ya tiene cuenta" for a registered email', async ({ page }, testInfo) => {
    const email = uniqueEmail(testInfo);
    await register(page, email);
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 15_000 });
    await page.context().clearCookies();

    await register(page, email);
    const emailInput = page.getByLabel('Email');
    await expect(page.getByText('Ese email ya tiene cuenta')).toBeVisible();
    await expect(emailInput).toHaveAttribute('aria-invalid', 'true');
    await expect(emailInput).toHaveAttribute('aria-describedby', 'email-error');
    await expect(page).toHaveURL(/\/register$/);
  });

  test('validates fields inline and summarises several errors', async ({ page }) => {
    await page.goto('/register');
    const email = page.getByLabel('Email');
    await email.fill('ana');
    await email.blur();
    await expect(
      page.getByText('Escribe un email válido, por ejemplo nombre@dominio.com.'),
    ).toBeVisible();
    await expect(email).toHaveAttribute('aria-describedby', 'email-error');

    const password = page.getByLabel('Contraseña');
    await password.fill('corta');
    await password.blur();
    await expect(page.getByText('La contraseña debe tener al menos 10 caracteres.')).toBeVisible();
    await expect(password).toHaveAttribute('aria-describedby', 'password-hint password-error');

    await page.getByRole('button', { name: 'Crear cuenta' }).click();
    await expect(page.locator('form').getByRole('alert')).toHaveText('Revisa los campos marcados.');
    await expect(email).toBeFocused();
    await expect(page).toHaveURL(/\/register$/);
  });
});

test.describe('login', () => {
  test('shows the generic error for wrong credentials', async ({ page }, testInfo) => {
    await page.goto('/login');
    await fillCredentials(page, uniqueEmail(testInfo), 'wrong-password-123');
    await page.getByRole('button', { name: 'Iniciar sesión' }).click();

    await expect(page.locator('form').getByRole('alert')).toHaveText(
      'Email o contraseña incorrectos.',
    );
    await expect(page).toHaveURL(/\/login$/);
  });

  test('signs out, protects the app again and honours ?next=', async ({ page }, testInfo) => {
    const email = uniqueEmail(testInfo);
    await register(page, email);
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 15_000 });

    await signOut(page);
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login\?next=%2Fdashboard$/);

    await page.goto('/accounts');
    await expect(page).toHaveURL(/\/login\?next=%2Faccounts$/);
    await expect(page.locator('form').getByRole('status')).toHaveText(
      'Tu sesión ha caducado. Vuelve a iniciar sesión.',
    );
    await fillCredentials(page, email, PASSWORD);
    await page.getByRole('button', { name: 'Iniciar sesión' }).click();
    await expect(page).toHaveURL(/\/accounts$/, { timeout: 15_000 });
  });

  test('keeps next on the link to register and is usable with the keyboard', async ({ page }) => {
    await page.goto('/login?next=%2Fposts');
    await expect(page.getByRole('link', { name: 'Crear cuenta' })).toHaveAttribute(
      'href',
      '/register?next=%2Fposts',
    );

    await page.locator('body').focus();
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Email')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Contraseña')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Crear cuenta' })).toBeFocused();
  });

  test('ignores a next value that points to another site', async ({ page }) => {
    await page.goto('/login?next=%2F%2Fevil.example');
    await expect(page.getByRole('link', { name: 'Crear cuenta' })).toHaveAttribute(
      'href',
      '/register',
    );
  });
});

const VIEWPORTS = [
  { width: 360, height: 780 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
];

for (const path of ['/login', '/register']) {
  for (const theme of ['light', 'dark'] as const) {
    for (const viewport of VIEWPORTS) {
      test(`${path} at ${viewport.width}px in ${theme} theme fits and passes axe`, async ({
        page,
        baseURL,
      }) => {
        await page.context().addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
        await page.setViewportSize(viewport);
        await page.goto(path);

        await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBeLessThanOrEqual(0);
        const card = await page.locator('form').boundingBox();
        expect(card?.width ?? 0).toBeLessThanOrEqual(400);

        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze();
        expect(results.violations).toEqual([]);
      });
    }
  }
}
