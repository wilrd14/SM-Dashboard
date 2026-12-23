/**
 * Runs the scheduled sync inside the Worker, without a public request: `fetchApp` is the app's own
 * handler. Throws when the endpoint does not answer 2xx, so Cloudflare marks the run as failed.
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
}
