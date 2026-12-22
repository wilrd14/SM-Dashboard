import { expect, test } from './support/fixtures';

test('home page responds', async ({ page }) => {
  const response = await page.goto('/');

  expect(response).not.toBeNull();
  expect(response?.ok()).toBe(true);
});

// Defect: `/` still shows the create-next-app template ("To get started, edit the page.tsx file.").
test.fail('opening the app at its root takes the owner to the dashboard', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible({
    timeout: 5_000,
  });
});
