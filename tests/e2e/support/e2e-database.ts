/** Owner of the e2e app; the server gets it as OWNER_EMAIL. */
export const E2E_OWNER_EMAIL = 'owner@example.com';

const E2E_DATABASE = 'sm_dashboard_e2e';
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/** Only databases created for these tests may be wiped, never the development one. */
export function isE2eDatabase(name: string): boolean {
  return name === E2E_DATABASE || name.startsWith(`${E2E_DATABASE}_`);
}

/**
 * The database the e2e server uses. A DATABASE_URL that is not an e2e database (CI, or a plain
 * `.env.local`) keeps its server and credentials but points to `sm_dashboard_e2e` instead.
 */
export function e2eDatabaseUrl(databaseUrl: string | undefined = process.env.DATABASE_URL): string {
  if (!databaseUrl) throw new Error('DATABASE_URL is required to run the e2e tests');
  const url = new URL(databaseUrl);
  if (!LOCAL_HOSTS.includes(url.hostname)) {
    throw new Error('The e2e tests only run against a local PostgreSQL server');
  }
  if (!isE2eDatabase(url.pathname.slice(1))) url.pathname = `/${E2E_DATABASE}`;
  return url.toString();
}
