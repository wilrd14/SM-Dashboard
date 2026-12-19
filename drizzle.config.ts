import { defineConfig } from 'drizzle-kit';

import { getEnv } from './src/shared/config/env';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema/index.ts',
  out: './src/db/migrations',
  dbCredentials: {
    url: getEnv().DATABASE_URL,
  },
});
