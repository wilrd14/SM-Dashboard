import type { Browser } from '@playwright/test';

import { addDailyMetrics, createAccount } from '../support/database';
import { expect, test } from '../support/fixtures';

const PLATFORMS = ['instagram', 'facebook', 'x', 'linkedin', 'tiktok', 'youtube', 'mock'];
const RUNS = 10;

type Timings = { ttfb: number; load: number; data: number; chart: number };

/** Notes, inside the page, the first frame with the KPI figures and the first with the chart line. */
function watchDashboard(): void {
  const seen: Record<string, number> = {};
  Object.assign(window, { dashboardSeen: seen });
  const check = () => {
    if (document.querySelector('[data-kpi]')) seen.data ??= performance.now();
    if (document.querySelector('.recharts-area-curve[d]')) seen.chart ??= performance.now();
    if (!seen.data || !seen.chart) requestAnimationFrame(check);
  };
  check();
}

/** Loads the dashboard in a new context, so nothing comes from the browser cache. */
async function measure(browser: Browser, width: number): Promise<Timings> {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(watchDashboard);
  await page.goto('/dashboard?range=90');
  await page.waitForFunction(
    () => (window as Window & { dashboardSeen?: Record<string, number> }).dashboardSeen?.chart,
  );
  const timings = await page.evaluate(() => {
    const [navigation] = performance.getEntriesByType(
      'navigation',
    ) as PerformanceNavigationTiming[];
    const { data = 0, chart = 0 } =
      (window as Window & { dashboardSeen?: Record<string, number> }).dashboardSeen ?? {};
    return {
      ttfb: navigation?.responseStart ?? 0,
      load: navigation?.loadEventEnd ?? 0,
      data,
      chart,
    };
  });
  await context.close();
  return timings;
}

function median(values: number[]): number {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
}

test('the dashboard loads its data in less than 1.5 s (RNF-06)', async ({ browser }) => {
  // The size RNF-06 asks for: 10 accounts with a year of metrics. The page shows 90 days.
  for (let index = 0; index < 10; index += 1) {
    const account = await createAccount({
      platform: PLATFORMS[index % PLATFORMS.length],
      handle: `cuenta-${index}`,
    });
    await addDailyMetrics(account, 365, (daysBack) => ({
      followers: 5000 - daysBack,
      impressions: 1000 + ((daysBack * 37) % 400),
      reach: 700 + ((daysBack * 23) % 300),
      engagements: 40 + (daysBack % 30),
    }));
  }

  const report = (label: string, runs: Timings[]) => {
    const text = (['ttfb', 'load', 'data', 'chart'] as const)
      .map((key) => {
        const values = runs.map((run) => run[key]);
        return `${key} ${Math.round(median(values))} (max ${Math.round(Math.max(...values))})`;
      })
      .join(' · ');
    process.stdout.write(`${label}: ${text} ms\n`);
  };

  report('first visit, 768 px', [await measure(browser, 768)]);
  for (const width of [360, 768, 1440]) {
    const runs: Timings[] = [];
    for (let run = 0; run < RUNS; run += 1) runs.push(await measure(browser, width));
    report(`${width} px, median of ${RUNS}`, runs);
    expect(median(runs.map((run) => run.data))).toBeLessThan(1500);
  }
});
