import { AppError } from '@12for12/shared';
import { createNeonDb } from '@12for12/db';
import type { AppServices } from './app.ts';
import type { AppConfig } from './config.ts';
import { IgdbCatalog } from './integrations/igdb.ts';
import { ConsoleMailer, ResendMailer } from './integrations/mailer.ts';
import { OpenAiImageModerator, unavailableModerator } from './integrations/moderation.ts';
import { R2Storage } from './integrations/r2.ts';
import { SteamGridDbCovers } from './integrations/steamgriddb.ts';
import { consoleLogger, type GameCatalog, type ObjectStorage } from './ports.ts';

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

/** Cache do index.html por instância: é um arquivo estático, muda só a cada deploy do web. */
function indexHtmlLoader(appUrl: string) {
  let cached: { html: string; at: number } | null = null;
  return async () => {
    if (cached && Date.now() - cached.at < 5 * 60_000) return cached.html;
    const res = await fetch(`${appUrl.replace(/\/$/, '')}/index.html`, { signal: AbortSignal.timeout(3_000) });
    if (!res.ok) throw new Error(`index.html respondeu ${res.status}`);
    cached = { html: await res.text(), at: Date.now() };
    return cached.html;
  };
}

export function createProductionServices(config: AppConfig): AppServices {
  const log = consoleLogger;

  const storage =
    config.R2_ACCOUNT_ID && config.R2_ACCESS_KEY_ID && config.R2_SECRET_ACCESS_KEY && config.R2_BUCKET && config.R2_PUBLIC_BASE_URL
      ? new R2Storage({
          accountId: config.R2_ACCOUNT_ID,
          accessKeyId: config.R2_ACCESS_KEY_ID,
          secretAccessKey: config.R2_SECRET_ACCESS_KEY,
          bucket: config.R2_BUCKET,
          publicBaseUrl: config.R2_PUBLIC_BASE_URL,
        })
      : disabledStorage;

  return {
    config,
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
    loadIndexHtml: indexHtmlLoader(config.APP_URL),
  };
}
