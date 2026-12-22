import { expect, test } from './support/fixtures';

test('home page responds', async ({ page }) => {
  const response = await page.goto('/');

  expect(response).not.toBeNull();
  expect(response?.ok()).toBe(true);
});
