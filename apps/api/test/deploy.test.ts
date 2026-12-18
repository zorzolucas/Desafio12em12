import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '@12for12/db';
import { loadConfig } from '../src/config.ts';
import { VercelBlobStorage } from '../src/integrations/blob.ts';
import { loadOrCreateSecret } from '../src/secrets.ts';
import { createTestDb, silentLogger } from './helpers.ts';

describe('configuração na Vercel', () => {
  it('tira o endereço do domínio de produção e aceita POSTGRES_URL', () => {
    const config = loadConfig({ POSTGRES_URL: 'postgres://x', VERCEL_PROJECT_PRODUCTION_URL: 'desafio12em12.vercel.app' });
    expect(config.APP_URL).toBe('https://desafio12em12.vercel.app');
    expect(config.DATABASE_URL).toBe('postgres://x');
    expect(config.BETTER_AUTH_SECRET).toBeUndefined();
  });

  it('APP_URL e DATABASE_URL explícitos têm prioridade', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgres://a',
      POSTGRES_URL: 'postgres://b',
      APP_URL: 'https://12em12.example.com',
      VERCEL_PROJECT_PRODUCTION_URL: 'outro.vercel.app',
    });
    expect(config.APP_URL).toBe('https://12em12.example.com');
    expect(config.DATABASE_URL).toBe('postgres://a');
  });

  it('recusa chave do Better Auth curta e falta de banco', () => {
    expect(() => loadConfig({ DATABASE_URL: 'postgres://a', APP_URL: 'https://a.b', BETTER_AUTH_SECRET: 'curta' })).toThrow(
      /BETTER_AUTH_SECRET/,
    );
    expect(() => loadConfig({ APP_URL: 'https://a.b' })).toThrow(/DATABASE_URL/);
  });
});

describe('Vercel Blob', () => {
  it('acha a loja pelo token ou pelo id e monta a URL pública', () => {
    expect(VercelBlobStorage.storeIdFromEnv({ BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_AbC123_segredo' })).toBe('AbC123');
    expect(VercelBlobStorage.storeIdFromEnv({ BLOB_STORE_ID: 'store_XyZ9' })).toBe('XyZ9');
    expect(VercelBlobStorage.storeIdFromEnv({})).toBeNull();
    const storage = new VercelBlobStorage('AbC123', silentLogger);
    expect(storage.publicUrl('covers/p/r.webp')).toBe('https://abc123.public.blob.vercel-storage.com/covers/p/r.webp');
  });
});

describe('segredo gerado no banco', () => {
  let db: Database;
  let close: () => Promise<void>;
  beforeAll(async () => ({ db, close } = await createTestDb()));
  afterAll(() => close());

  it('gera uma vez e devolve o mesmo valor depois', async () => {
    const first = await loadOrCreateSecret(db, 'teste');
    const [again, other] = await Promise.all([loadOrCreateSecret(db, 'teste'), loadOrCreateSecret(db, 'outro')]);
    expect(first).toHaveLength(43);
    expect(again).toBe(first);
    expect(other).not.toBe(first);
  });
});
