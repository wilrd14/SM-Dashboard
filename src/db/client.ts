import { getCloudflareContext } from '@opennextjs/cloudflare';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import { getEnv } from '@/shared/config/env';

declare global {
  interface CloudflareEnv {
    HYPERDRIVE: { connectionString: string };
  }
}

const globalForDb = globalThis as typeof globalThis & {
  postgresClient?: ReturnType<typeof postgres>;
};

function getClient(): ReturnType<typeof postgres> {
  globalForDb.postgresClient ??= postgres(getEnv().DATABASE_URL);
  return globalForDb.postgresClient;
}

type Database = ReturnType<typeof drizzle>;

const requestDatabases = new WeakMap<object, Database>();

/**
 * Database of the current Workers invocation. A socket cannot be used from another request, so each
 * one has its own client. The runtime closes its sockets when the invocation ends, and Hyperdrive
 * keeps the real connections to Postgres open.
 * Docs: https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-drivers-and-libraries/postgres-js/
 */
function getRequestDb(): Database {
  const { env, ctx } = getCloudflareContext();
  let database = requestDatabases.get(ctx);
  if (!database) {
    // 5 leaves room within the 6 simultaneous connections that Workers allows per request.
    // `fetch_types` costs a round trip and is not needed: Drizzle parses the array columns.
    database = drizzle(postgres(env.HYPERDRIVE.connectionString, { max: 5, fetch_types: false }));
    requestDatabases.set(ctx, database);
  }
  return database;
}

// https://developers.cloudflare.com/workers/runtime-apis/web-standards/#navigatoruseragent
const onWorkers = globalThis.navigator?.userAgent === 'Cloudflare-Workers';

/** Single Drizzle instance for the process; on Workers, it stands for the one of each request. */
export const db: Database = onWorkers
  ? new Proxy({} as Database, { get: (_, key) => Reflect.get(getRequestDb(), key) })
  : drizzle(getClient());
