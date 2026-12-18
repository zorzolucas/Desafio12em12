// Interfaces das integrações externas. O domínio só conhece estas interfaces;
// as implementações reais ficam em src/integrations e os testes usam fakes.

export type CatalogGame = {
  igdbId: number;
  title: string;
  coverImageId: string | null;
  steamAppId: number | null;
  platformIds: number[];
  releaseYear: number | null;
};

export interface GameCatalog {
  search(query: string): Promise<CatalogGame[]>;
  getById(igdbId: number): Promise<CatalogGame | null>;
}

export type CoverOption = { source: 'igdb' | 'steam' | 'steamgriddb'; ref: string; url: string };

export interface AlternativeCovers {
  /** Capas alternativas (SteamGridDB). */
  find(input: { title: string; steamAppId: number | null }): Promise<CoverOption[]>;
}

export interface ObjectStorage {
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  delete(keys: string[]): Promise<void>;
  publicUrl(key: string): string;
}

export type ModerationVerdict = { allowed: true } | { allowed: false; categories: string[] };

export interface ImageModerator {
  /** Lança AppError MODERATION_UNAVAILABLE quando o serviço falha. */
  check(image: Uint8Array, mimeType: string): Promise<ModerationVerdict>;
}

export type MailMessage = { to: string; subject: string; text: string; html: string };

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

export interface Logger {
  info(message: string, data?: unknown): void;
  warn(message: string, data?: unknown): void;
  error(message: string, data?: unknown): void;
}

export const consoleLogger: Logger = {
  info: (m, d) => console.info(m, d ?? ''),
  warn: (m, d) => console.warn(m, d ?? ''),
  error: (m, d) => console.error(m, d ?? ''),
};
