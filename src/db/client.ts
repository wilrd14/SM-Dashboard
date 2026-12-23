import { getCloudflareContext } from '@opennextjs/cloudflare';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

import { getEnv } from '@/shared/config/env';
import { errorReason, logger } from '@/shared/lib/logger';

declare global {
  interface CloudflareEnv {
    HYPERDRIVE: { connectionString: string };
  }
}

const globalForDb = globalThis as typeof globalThis & { databasePool?: Pool };

function createPool(connectionString: string): Pool {
  // At most 5, since Workers allows 6 simultaneous connections per request.
  const pool = new Pool({ connectionString, max: 5 });
  // Without a listener, losing an idle connection (a database restart) would end the process.
  pool.on('error', (error) => {
    logger.warn('Idle database connection lost', { reason: errorReason(error) });
  });
  return pool;
}

function getProcessPool(): Pool {
  globalForDb.databasePool ??= createPool(getEnv().DATABASE_URL);
  return globalForDb.databasePool;
}

function createDatabase(pool: Pool) {
  return drizzle(pool);
}

type Database = ReturnType<typeof createDatabase>;

const requestDatabases = new WeakMap<object, Database>();

/**
 * Database of the current Workers invocation. A socket cannot be used from another request, so each
 * one has its own pool. The runtime closes its sockets when the invocation ends, and Hyperdrive
 * keeps the real connections to Postgres open. A pool and not a single client, because parts of a
 * page query in parallel and a transaction needs a connection of its own.
 * Docs: https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-drivers-and-libraries/drizzle-orm/
 */
function getRequestDb(): Database {
  const { env, ctx } = getCloudflareContext();
  let database = requestDatabases.get(ctx);
  if (!database) {
    database = createDatabase(createPool(env.HYPERDRIVE.connectionString));
    requestDatabases.set(ctx, database);
  }
  return database;
}

// https://developers.cloudflare.com/workers/runtime-apis/web-standards/#navigatoruseragent
const onWorkers = globalThis.navigator?.userAgent === 'Cloudflare-Workers';

/** Single Drizzle instance for the process; on Workers, it stands for the one of each request. */
export const db: Database = onWorkers
  ? new Proxy({} as Database, { get: (_, key) => Reflect.get(getRequestDb(), key) })
  : createDatabase(getProcessPool());
