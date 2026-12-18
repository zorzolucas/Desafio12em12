import { del, put } from '@vercel/blob';
import type { Logger, ObjectStorage } from '../ports.ts';

/**
 * Vercel Blob (loja pública). As credenciais entram sozinhas quando a loja é
 * ligada ao projeto na Vercel: BLOB_READ_WRITE_TOKEN e/ou BLOB_STORE_ID + OIDC.
 * A biblioteca lê essas variáveis por conta própria; aqui só precisamos do id
 * da loja para montar a URL pública a partir da chave guardada no banco.
 */
export class VercelBlobStorage implements ObjectStorage {
  constructor(
    private readonly storeId: string,
    private readonly log: Logger,
  ) {}

  /** Id da loja a partir das variáveis que a Vercel injeta, ou null se não houver loja ligada. */
  static storeIdFromEnv(env: { BLOB_STORE_ID?: string | undefined; BLOB_READ_WRITE_TOKEN?: string | undefined }): string | null {
    const explicit = env.BLOB_STORE_ID?.trim();
    if (explicit) return explicit.replace(/^store_/, '');
    const token = env.BLOB_READ_WRITE_TOKEN?.trim();
    if (!token) return null;
    // Formato: vercel_blob_rw_<storeId>_<segredo>
    const storeId = token.split('_')[3];
    return storeId ? storeId : null;
  }

  async put(key: string, body: Uint8Array, contentType: string) {
    const result = await put(key, Buffer.from(body), {
      access: 'public',
      contentType,
      addRandomSuffix: false,
      cacheControlMaxAge: 31_536_000, // chave nova a cada upload
    });
    const expected = this.publicUrl(key);
    if (new URL(result.url).href !== new URL(expected).href) {
      this.log.warn('Vercel Blob devolveu uma URL diferente da esperada', { expected, got: result.url });
    }
  }

  async delete(keys: string[]) {
    if (keys.length === 0) return;
    await del(keys.map((key) => this.publicUrl(key)));
  }

  publicUrl(key: string) {
    return `https://${this.storeId.toLowerCase()}.public.blob.vercel-storage.com/${key}`;
  }
}
