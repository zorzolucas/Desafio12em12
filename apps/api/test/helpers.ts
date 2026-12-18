import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { AppError, type ErrorCode } from '@12for12/shared';
import { schema, user, type Database } from '@12for12/db';
import type { DomainDeps } from '../src/domain/context.ts';
import type { CatalogGame, GameCatalog, ImageModerator, Logger, ObjectStorage } from '../src/ports.ts';

const migrationsFolder = fileURLToPath(new URL('../../../packages/db/migrations', import.meta.url));

export async function createTestDb(): Promise<{ db: Database; close: () => Promise<void> }> {
  const client = new PGlite();
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder });
  return { db: db as unknown as Database, close: () => client.close() };
}

export class FakeCatalog implements GameCatalog {
  readonly games = new Map<number, CatalogGame>();

  add(game: Partial<CatalogGame> & Pick<CatalogGame, 'igdbId' | 'title'>): CatalogGame {
    const full: CatalogGame = {
      coverImageId: `co${game.igdbId}`,
      steamAppId: null,
      platformIds: [6],
      releaseYear: 2020,
      ...game,
    };
    this.games.set(full.igdbId, full);
    return full;
  }

  async search(query: string) {
    return [...this.games.values()].filter((g) => g.title.toLowerCase().includes(query.toLowerCase()));
  }

  async getById(igdbId: number) {
    return this.games.get(igdbId) ?? null;
  }
}

export class FakeStorage implements ObjectStorage {
  readonly objects = new Map<string, { body: Uint8Array; contentType: string }>();
  readonly deleted: string[] = [];

  async put(key: string, body: Uint8Array, contentType: string) {
    this.objects.set(key, { body, contentType });
  }

  async delete(keys: string[]) {
    for (const key of keys) {
      this.objects.delete(key);
      this.deleted.push(key);
    }
  }

  publicUrl(key: string) {
    return `https://cdn.test/${key}`;
  }
}

export class FakeModerator implements ImageModerator {
  verdict: 'allow' | 'block' | 'down' = 'allow';
  async check() {
    if (this.verdict === 'down') throw new AppError('MODERATION_UNAVAILABLE');
    return this.verdict === 'allow' ? { allowed: true as const } : { allowed: false as const, categories: ['sexual'] };
  }
}

export const silentLogger: Logger = { info() {}, warn() {}, error() {} };

export function makeDeps(db: Database) {
  const catalog = new FakeCatalog();
  const storage = new FakeStorage();
  const deps: DomainDeps = { db, catalog, storage, log: silentLogger };
  return { deps, catalog, storage };
}

let userSeq = 0;

/** Cria um usuário direto no banco e devolve o "actor" usado pelo domínio. */
export async function createUser(db: Database, opts: { verified?: boolean; handle?: string } = {}) {
  userSeq += 1;
  const id = `user_${userSeq}_${Math.random().toString(36).slice(2, 8)}`;
  const handle = opts.handle ?? `jogador_${userSeq}`;
  await db.insert(user).values({
    id,
    name: handle,
    email: `${id}@test.dev`,
    emailVerified: opts.verified ?? true,
    handle,
  });
  return { userId: id, emailVerified: opts.verified ?? true, handle };
}

/** Garante que a promessa falha com o código de erro esperado. */
export async function expectCode(promise: Promise<unknown>, code: ErrorCode) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError && error.code === code) return;
    throw new Error(`Esperava ${code}, veio ${error instanceof AppError ? error.code : String(error)}`);
  }
  throw new Error(`Esperava ${code}, mas não houve erro`);
}
