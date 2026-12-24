// Entry point of the Cloudflare Worker: the app built by OpenNext plus the Cron Trigger.
// https://opennext.js.org/cloudflare/howtos/custom-worker
import process from 'node:process';

import app from './.open-next/worker.js';
import { triggerScheduledSync } from './src/cron-trigger';

function handleRequest(request, env, ctx) {
  // `env.ts` requires it. `src/db/client.ts` reads the binding itself on every request.
  process.env.DATABASE_URL = env.HYPERDRIVE.connectionString;
  return app.fetch(request, env, ctx);
}

const worker = {
  fetch: handleRequest,
  scheduled: (_event, env, ctx) =>
    triggerScheduledSync((request) => handleRequest(request, env, ctx), env),
};

export default worker;
