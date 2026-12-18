// Aplica as migrations em packages/db/migrations no banco de DATABASE_URL.
// Roda no build de produção da Vercel (scripts/vercel-build.mjs).
import { fileURLToPath } from 'node:url';
import { Pool, neonConfig } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-serverless';
import { migrate } from 'drizzle-orm/neon-serverless/migrator';
import ws from 'ws';

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || process.env.POSTGRES_URL;
if (!url) {
  console.error('migrate: defina DATABASE_URL');
  process.exit(1);
}

neonConfig.webSocketConstructor = ws;
// Mesmo ajuste de packages/db/src/index.ts, para testar o build contra um Postgres local.
if (process.env.NEON_WS_PROXY) {
  const proxy = process.env.NEON_WS_PROXY;
  neonConfig.wsProxy = (host, port) => `${proxy}/v1?address=${host}:${port}`;
  neonConfig.useSecureWebSocket = false;
  neonConfig.pipelineTLS = false;
  neonConfig.pipelineConnect = false;
}
const pool = new Pool({ connectionString: url });
try {
  await migrate(drizzle({ client: pool }), {
    migrationsFolder: fileURLToPath(new URL('../migrations', import.meta.url)),
  });
  console.log('migrate: banco em dia');
} finally {
  await pool.end();
}
// O WebSocket do driver pode segurar o processo aberto depois do pool.end();
// no build isso travaria o deploy, então encerramos explicitamente.
process.exit(0);
