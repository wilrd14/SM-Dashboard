import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import { getEnv } from '@/shared/config/env';

const globalForDb = globalThis as typeof globalThis & {
  postgresClient?: ReturnType<typeof postgres>;
};

function getClient(): ReturnType<typeof postgres> {
  globalForDb.postgresClient ??= postgres(getEnv().DATABASE_URL);
  return globalForDb.postgresClient;
}

/** Single Drizzle instance for the process. */
export const db = drizzle(getClient());
