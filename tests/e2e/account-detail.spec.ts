import { addDailyMetrics, addPosts, createAccount, daysAgo } from './support/database';
import { expect, test } from './support/fixtures';

// F2 — Account detail (RF-06).

test('one click from the dashboard shows the series and the 5 best posts', async ({ page }) => {
  const account = await createAccount({ platform: 'instagram', displayName: 'Café Luna' });
  await addDailyMetrics(account, 30, () => ({
    followers: 1234,
    impressions: 200,
    reach: 100,
    engagements: 10,
  }));
  // The rate grows with the number: "Post 6" is the best one and "Post 1" is left out.
  await addPosts(
    account,
    [3, 6, 1, 5, 2, 4].map((n) => ({
      caption: `Post ${n}`,
      publishedAt: daysAgo(n),
      reach: 100,
      engagements: n,
    })),
  );
  await addPosts(account, [
    { caption: 'Post antiguo', publishedAt: daysAgo(60), reach: 100, engagements: 90 },
  ]);

  await page.goto('/dashboard');
  await page.getByRole('link', { name: /Café Luna/ }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Café Luna' })).toBeVisible();
  await expect(page.getByText('Activa')).toBeVisible();
  await expect(
    page.getByRole('img', { name: /^Seguidores por día.*Último valor: 1\.234/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('img', {
      name: /^Impresiones y alcance.*Impresiones: 6\.000\. Alcance: 3\.000/,
    }),
  ).toBeVisible();
  await expect(page.getByRole('img', { name: /^Interacciones por día.*Total: 300/ })).toBeVisible();

  const best = page.getByRole('region', { name: 'Mejores publicaciones' }).getByRole('listitem');
  await expect(best).toContainText(['Post 6', 'Post 5', 'Post 4', 'Post 3', 'Post 2']);
  await expect(best).toHaveCount(5);
  await expect(best.first()).toContainText('6 %');
  await expect(best.first().getByRole('link', { name: /Ver en Instagram/ })).toHaveAttribute(
    'href',
    'https://example.com/posts/Post%206',
  );

  await page.getByRole('link', { name: '90 días' }).click();
  await expect(best.first()).toContainText('Post antiguo');
});

test('an unknown account and an account of someone else are both not found', async ({ page }) => {
  const foreign = await createAccount({
    displayName: 'Cuenta ajena',
    ownerEmail: 'someone-else@example.com',
  });

  for (const id of [foreign, '00000000-0000-4000-8000-000000000000', 'not-an-id']) {
    await page.goto(`/accounts/${id}`);
    await expect(page.getByRole('heading', { name: 'No encontramos esta cuenta' })).toBeVisible();
    await expect(page.getByText('Cuenta ajena')).toHaveCount(0);
  }
});
