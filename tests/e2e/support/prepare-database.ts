// Runs with plain `node` before the e2e server starts: creates and migrates its database.
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required');
const name = new URL(databaseUrl).pathname.slice(1);

const admin = postgres(databaseUrl, { database: 'postgres', max: 1 });
const existing = await admin`select 1 from pg_database where datname = ${name}`;
if (existing.length === 0) await admin`create database ${admin(name)}`;
await admin.end();

const client = postgres(databaseUrl, { max: 1, onnotice: () => undefined });
await migrate(drizzle(client), { migrationsFolder: 'src/db/migrations' });
await client.end();
