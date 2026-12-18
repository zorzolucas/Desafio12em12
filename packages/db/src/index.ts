import { Pool, neonConfig } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-serverless';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import ws from 'ws';
import * as schema from './schema.ts';

export * from './schema.ts';
export { schema };

export type Schema = typeof schema;
/** Tipo comum ao Neon (produção) e ao PGlite (testes). Transações também cabem aqui. */
export type Database = PgDatabase<PgQueryResultHKT, Schema>;

export type DbHandle = { db: Database; close: () => Promise<void> };

/**
 * Conexão por requisição via WebSocket: a trava do painel (SELECT … FOR UPDATE)
 * exige transação interativa, que o driver HTTP do Neon não oferece.
 */
export function createNeonDb(connectionString: string): DbHandle {
  neonConfig.webSocketConstructor = ws;
  const pool = new Pool({ connectionString });
  const db = drizzle({ client: pool, schema });
  return { db: db as unknown as Database, close: () => pool.end() };
}
