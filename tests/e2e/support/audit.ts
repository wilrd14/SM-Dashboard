import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page, TestInfo } from '@playwright/test';

import { addDailyMetrics, addPosts, createAccount, daysAgo, sql } from './database';
import { expect } from './fixtures';

export const THEMES = ['light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

const WIDTHS = [1440, 768, 360];

/** Applies the theme the way the app does: from its cookie, before the first paint. */
export async function useTheme(page: Page, baseURL: string | undefined, theme: Theme) {
  await page.context().addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
}

/**
 * Reported findings, one element and rule each: any other element or rule still fails the audit.
 * Delete the entry when its defect is fixed.
 */
const REPORTED = [
  // T-035: the button shows "SM", which its accessible name does not contain.
  { rule: 'label-content-name-mismatch', html: 'aria-label="Menú de usuario"' },
  // T-035: the link shows "22 dic 2026" and its accessible name says "22/12/2026".
  { rule: 'label-content-name-mismatch', html: 'aria-label="Publicado el ' },
  // T-035: `aria-controls` points to the list, which is not rendered without results.
  { rule: 'aria-valid-attr-value', html: 'id="timezone-search"' },
  // Not a defect: Radix hides the page while a menu is open and keeps the focus inside the menu
  // (checked in keyboard.spec.ts), but axe only recognizes that for dialogs.
  { rule: 'aria-hidden-focus', html: '<div class="flex min-h-dvh ' },
];

type AuditOptions = {
  widths?: number[];
  /** Runs after each resize, for states that a resize can end. */
  beforeEach?: () => Promise<void>;
};

/** Checks the page as it is now, at each width: no sideways scroll, axe, and a screenshot. */
export async function audit(
  page: Page,
  testInfo: TestInfo,
  state: string,
  { widths = WIDTHS, beforeEach }: AuditOptions = {},
): Promise<void> {
  for (const width of widths) {
    await page.setViewportSize({ width, height: width === 360 ? 740 : 900 });
    await beforeEach?.();
    const where = `${state} at ${width} px`;

    // Polled: the chart takes a moment to follow a resize.
    const overflow = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
    await expect.soft
      .poll(overflow, `${where}: sideways scroll of the document`)
      .toBeLessThanOrEqual(0);

    const path = testInfo.outputPath(`${state}-${width}.png`);
    // The Next.js development badge is not part of the app.
    // Hiding the caret would edit the inputs, which React reports as a hydration error.
    const style = 'nextjs-portal { display: none }';
    await page.screenshot({ path, fullPage: true, caret: 'initial', style });

    const { violations } = await new AxeBuilder({ page }).exclude('nextjs-portal').analyze();
    const found = violations
      .filter(({ impact }) => impact === 'serious' || impact === 'critical')
      .flatMap(({ id, impact, nodes }) =>
        nodes.map((node) => ({ id, impact, target: node.target.join(' '), html: node.html })),
      )
      .filter(
        ({ id, html }) => !REPORTED.some((known) => known.rule === id && html.includes(known.html)),
      );
    expect.soft(found, `${where}: axe`).toEqual([]);
  }
}

/** Six networks in every state an account can have, with a month of posts and unread alerts. */
export async function seedDemoData(): Promise<{ healthy: string }> {
  const names = {
    instagram: 'Café Luna',
    facebook: 'Café Luna Santo Domingo y Santiago de los Caballeros',
    youtube: 'Canal Luna',
    tiktok: 'Luna en corto',
    x: 'Luna al día',
    linkedin: 'Café Luna Empresas',
  };
  const ids: Record<string, string> = {};
  for (const [index, [platform, displayName]] of Object.entries(names).entries()) {
    const id = await createAccount({
      platform,
      displayName,
      handle: `luna.${platform}`,
      lastSyncedAt: platform === 'linkedin' ? null : daysAgo(index / 24),
    });
    ids[platform] = id;
    if (platform === 'linkedin') continue;
    await addDailyMetrics(id, 60, (daysBack) => ({
      followers: 12_000 * (index + 1) - daysBack * 35,
      impressions: 900 + ((daysBack * 137) % 400) * (index + 1),
      reach: platform === 'youtube' ? null : 500 + ((daysBack * 91) % 300),
      engagements: 40 + ((daysBack * 17) % 60),
    }));
    await addPosts(
      id,
      Array.from({ length: 7 }, (_, n) => ({
        caption: `${displayName}: ${n + 1} ideas para preparar un buen café en casa sin equipo caro`,
        publishedAt: daysAgo(n * 3 + index / 5),
        impressions: 1000 + n * 90,
        reach: platform === 'youtube' ? null : 800 + n * 50,
        engagements: platform === 'tiktok' ? null : 30 + n * 11,
      })),
    );
  }
  const { instagram: healthy = '', facebook = '', x = '' } = ids;
  await sql`update social_account set status = 'needs_reauth' where id = ${facebook}`;
  await sql`update social_account set status = 'error' where id = ${x}`;
  await sql`update social_account set last_manual_sync_at = now() where id = ${healthy}`;
  await sql`
    insert into notification (user_id, type, message, link, read_at)
    select user_id, 'account_needs_reauth'::notification_type,
           'La cuenta luna.facebook de Facebook requiere reconexión.', '/accounts', null
    from social_account where id = ${facebook}
    union all
    select user_id, 'sync_failed'::notification_type,
           'No se pudieron sincronizar las métricas de luna.x (X).', '/accounts', now()
    from social_account where id = ${x}`;
  return { healthy };
}

/** Presses Tab until `target` has the focus, which must be visible. Never goes backwards. */
export async function tabTo(page: Page, target: Locator, maxPresses = 25): Promise<void> {
  const focused = () => target.evaluate((element) => element === document.activeElement);
  for (let presses = 0; !(await focused()); presses += 1) {
    expect(presses, `Tab never reached ${target}`).toBeLessThan(maxPresses);
    await page.keyboard.press('Tab');
  }
  await expectFocusRing(target);
}

/** The global focus ring of the app: a 2 px outline (Brief §5.1). */
export async function expectFocusRing(target: Locator): Promise<void> {
  await expect(target).toBeFocused();
  await expect(target).toHaveCSS('outline-style', 'solid');
  await expect(target).toHaveCSS('outline-width', '2px');
}
