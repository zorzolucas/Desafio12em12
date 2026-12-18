import { AppError } from '@12for12/shared';
import { createNeonDb, type Database } from '@12for12/db';
import type { AppServices } from './app.ts';
import { fallbackIndexHtml } from './og.ts';
import type { AppConfig } from './config.ts';
import { IgdbCatalog } from './integrations/igdb.ts';
import { ConsoleMailer, ResendMailer } from './integrations/mailer.ts';
import { OpenAiImageModerator, unavailableModerator } from './integrations/moderation.ts';
import { VercelBlobStorage } from './integrations/blob.ts';
import { R2Storage } from './integrations/r2.ts';
import { SteamGridDbCovers } from './integrations/steamgriddb.ts';
import { consoleLogger, type GameCatalog, type Logger, type ObjectStorage } from './ports.ts';
import { loadOrCreateSecret } from './secrets.ts';

const unavailableCatalog: GameCatalog = {
  async search() {
    throw new AppError('UPSTREAM_UNAVAILABLE', 'Catálogo de jogos não configurado');
  },
  async getById() {
    throw new AppError('UPSTREAM_UNAVAILABLE', 'Catálogo de jogos não configurado');
  },
};

const disabledStorage: ObjectStorage = {
  async put() {
    throw new AppError('UPSTREAM_UNAVAILABLE', 'Upload de capas não configurado');
  },
  async delete() {},
  publicUrl: (key) => key,
};

export function createProductionServices(config: AppConfig): AppServices {
  const log = consoleLogger;

  const storage = chooseStorage(config, log);
  const emailEnabled = Boolean(config.RESEND_API_KEY);
  if (!emailEnabled) {
    log.warn('E-mail não configurado: contas entram já confirmadas e o link de nova senha vai só para o log.');
  }

  // Uma leitura por instância; se falhar, tenta de novo na próxima requisição.
  let secret: Promise<string> | null = null;
  const authSecret = (db: Database) => {
    if (config.BETTER_AUTH_SECRET) return Promise.resolve(config.BETTER_AUTH_SECRET);
    secret ??= loadOrCreateSecret(db, 'better_auth_secret').catch((error: unknown) => {
      secret = null;
      throw error;
    });
    return secret;
  };

  return {
    config,
    authSecret,
    emailEnabled,
    openDb: () => createNeonDb(config.DATABASE_URL),
    makeCatalog: (db) =>
      config.TWITCH_CLIENT_ID && config.TWITCH_CLIENT_SECRET
        ? new IgdbCatalog({ clientId: config.TWITCH_CLIENT_ID, clientSecret: config.TWITCH_CLIENT_SECRET, db, log })
        : unavailableCatalog,
    alternativeCovers: config.STEAMGRIDDB_API_KEY ? new SteamGridDbCovers({ apiKey: config.STEAMGRIDDB_API_KEY, log }) : null,
    storage,
    moderator: config.OPENAI_API_KEY
      ? new OpenAiImageModerator({
          apiKey: config.OPENAI_API_KEY,
          thresholds: { sexual: config.MODERATION_THRESHOLD_SEXUAL, violence: config.MODERATION_THRESHOLD_VIOLENCE },
          log,
        })
      : unavailableModerator,
    mailer: config.RESEND_API_KEY ? new ResendMailer(config.RESEND_API_KEY, config.EMAIL_FROM) : new ConsoleMailer(log),
    log,
    loadIndexHtml: async () => fallbackIndexHtml,
  };
}

function chooseStorage(config: AppConfig, log: Logger): ObjectStorage {
  if (config.R2_ACCOUNT_ID && config.R2_ACCESS_KEY_ID && config.R2_SECRET_ACCESS_KEY && config.R2_BUCKET && config.R2_PUBLIC_BASE_URL) {
    return new R2Storage({
      accountId: config.R2_ACCOUNT_ID,
      accessKeyId: config.R2_ACCESS_KEY_ID,
      secretAccessKey: config.R2_SECRET_ACCESS_KEY,
      bucket: config.R2_BUCKET,
      publicBaseUrl: config.R2_PUBLIC_BASE_URL,
    });
  }
  const blobStore = VercelBlobStorage.storeIdFromEnv(config);
  if (blobStore) return new VercelBlobStorage(blobStore, log);
  return disabledStorage;
}
