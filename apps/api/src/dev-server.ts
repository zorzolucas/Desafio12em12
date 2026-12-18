// Servidor local. Com DATABASE_URL=pglite (padrão), usa um Postgres embutido
// em ./.pglite-dev, com as migrations aplicadas; nada para instalar.
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { schema, type Database } from '@12for12/db';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { fallbackIndexHtml } from './og.ts';
import { createProductionServices } from './services.ts';

try {
  process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
} catch {
  // sem .env: segue com os padrões abaixo
}

const env = {
  DATABASE_URL: 'pglite',
  APP_URL: 'http://localhost:5173',
  BETTER_AUTH_SECRET: 'dev-secret-dev-secret-dev-secret-0000',
  RATE_LIMIT_ENABLED: 'false',
  ...process.env,
};
const config = loadConfig(env);
const services = createProductionServices(config);

if (config.DATABASE_URL === 'pglite') {
  const client = new PGlite(fileURLToPath(new URL('../.pglite-dev', import.meta.url)));
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../../packages/db/migrations', import.meta.url)) });
  services.openDb = () => ({ db: db as unknown as Database, close: async () => {} });
}
services.loadIndexHtml = async () => fallbackIndexHtml;

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: createApp(services).fetch, port });
console.info(`API em http://localhost:${port} (banco: ${config.DATABASE_URL === 'pglite' ? 'PGlite local' : 'DATABASE_URL'})`);
