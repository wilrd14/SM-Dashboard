import { z } from 'zod';

const summarySchema = z.object({ failed: z.number() });

/**
 * Runs the scheduled sync inside the Worker, without a public request: `fetchApp` is the app's own
 * handler. Throws when the endpoint does not answer 2xx, so Cloudflare marks the run as failed.
 * Accounts that failed are only logged: the run did its work and the next one tries them again.
 */
export async function triggerScheduledSync(
  fetchApp: (request: Request) => Promise<Response>,
  env: { APP_URL: string; CRON_SECRET?: string },
): Promise<void> {
  const response = await fetchApp(
    new Request(new URL('/api/cron/sync-metrics', env.APP_URL), {
      method: 'POST',
      headers: { authorization: `Bearer ${env.CRON_SECRET ?? ''}` },
    }),
  );
  // Reading the body to the end keeps the invocation alive until the sync has finished.
  const body = await response.text();
  if (!response.ok) {
    throw new Error(`Scheduled sync answered ${response.status}: ${body.slice(0, 200)}`);
  }
  const { failed } = summarySchema.parse(JSON.parse(body));
  if (failed > 0) {
    // Not `logger`, which writes plain output: Workers Logs only marks `console.error` as an error.
    console.error(`Scheduled sync finished with ${failed} failed accounts`);
  }
}
