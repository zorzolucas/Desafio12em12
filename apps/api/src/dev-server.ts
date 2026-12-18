// Servidor local. Com DATABASE_URL=pglite (padrão), usa um Postgres embutido
// em ./.pglite-dev, com as migrations aplicadas; nada para instalar.
// Sem as chaves externas, entra um catálogo de exemplo, capas em memória e
// moderação liberada, para dar para usar o front de ponta a ponta.
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { schema, type Database } from '@12for12/db';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { FixtureCatalog, MemoryStorage, permissiveModerator } from './dev/fakes.ts';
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
const notes: string[] = [];

if (config.DATABASE_URL === 'pglite') {
  const client = new PGlite(fileURLToPath(new URL('../.pglite-dev', import.meta.url)));
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../../packages/db/migrations', import.meta.url)) });
  services.openDb = () => ({ db: db as unknown as Database, close: async () => {} });
  notes.push('banco: PGlite local');
}
if (!config.TWITCH_CLIENT_ID) {
  const catalog = new FixtureCatalog();
  services.makeCatalog = () => catalog;
  notes.push('catálogo: exemplo');
}
const memory = new MemoryStorage();
if (!config.R2_BUCKET) {
  services.storage = memory;
  notes.push('capas: memória');
}
if (!config.OPENAI_API_KEY) {
  services.moderator = permissiveModerator(services.log);
  notes.push('moderação: liberada');
}
services.loadIndexHtml = async () => fallbackIndexHtml;

const app = createApp(services);
const port = Number(process.env.PORT ?? 8787);

serve({
  port,
  fetch: (req) => {
    const { pathname } = new URL(req.url);
    if (pathname.startsWith('/dev-uploads/')) {
      const object = memory.objects.get(decodeURIComponent(pathname.slice('/dev-uploads/'.length)));
      return object
        ? new Response(new Blob([new Uint8Array(object.body)]), { headers: { 'Content-Type': object.contentType } })
        : new Response('Not found', { status: 404 });
    }
    return app.fetch(req);
  },
});
console.info(`API em http://localhost:${port} (${notes.join(', ') || 'serviços reais'})`);
