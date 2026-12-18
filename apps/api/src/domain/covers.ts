import { AppError, type CoverSource, type ExternalCoverInput } from '@12for12/shared';
import type { games } from '@12for12/db';

type Game = typeof games.$inferSelect;
export type Cover = { source: CoverSource; ref: string };

export const igdbCoverUrl = (imageId: string) =>
  `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/${imageId}.jpg`;

/** Capa vertical 600x900 da Steam, servida pela CDN sem chave. */
export const steamCoverUrl = (appId: number | string) =>
  `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/library_600x900.jpg`;

export function coverUrl(
  source: CoverSource | null,
  ref: string | null,
  uploadUrl: (key: string) => string,
): string | null {
  if (!source || !ref) return null;
  switch (source) {
    case 'igdb':
      return igdbCoverUrl(ref);
    case 'steam':
      return steamCoverUrl(ref);
    case 'steamgriddb':
      return ref;
    case 'upload':
      return uploadUrl(ref);
  }
}

/** Capa padrão: IGDB, depois Steam. Jogo manual sem upload fica sem capa. */
export function defaultCover(game: Game): Cover | null {
  if (game.igdbCoverImageId) return { source: 'igdb', ref: game.igdbCoverImageId };
  if (game.steamAppId) return { source: 'steam', ref: String(game.steamAppId) };
  return null;
}

/** Aceita só capas externas que pertencem ao jogo, para ninguém apontar o card para qualquer URL. */
export function validateExternalCover(input: ExternalCoverInput, game: Game): Cover {
  switch (input.source) {
    case 'igdb':
      if (!game.igdbCoverImageId || input.ref !== game.igdbCoverImageId) {
        throw new AppError('INVALID_COVER', 'Essa capa do IGDB não é deste jogo');
      }
      return { source: 'igdb', ref: input.ref };
    case 'steam':
      if (!game.steamAppId || input.ref !== String(game.steamAppId)) {
        throw new AppError('INVALID_COVER', 'Essa capa da Steam não é deste jogo');
      }
      return { source: 'steam', ref: input.ref };
    case 'steamgriddb': {
      let url: URL;
      try {
        url = new URL(input.ref);
      } catch {
        throw new AppError('INVALID_COVER', 'URL de capa inválida');
      }
      const host = url.hostname;
      if (url.protocol !== 'https:' || !(host === 'steamgriddb.com' || host.endsWith('.steamgriddb.com'))) {
        throw new AppError('INVALID_COVER', 'A capa precisa vir do SteamGridDB');
      }
      return { source: 'steamgriddb', ref: url.toString() };
    }
  }
}
