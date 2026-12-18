import { igdbCoverUrl, steamCoverUrl, type GameRefInput } from '@12for12/shared';
import type { CatalogGame, Rec } from './queries.ts';

/** Chave estável de um resultado da busca (IGDB e Steam podem repetir números). */
export const catalogKey = (game: CatalogGame) => (game.source === 'igdb' ? `igdb:${game.igdbId}` : `steam:${game.steamAppId}`);

/** Referência que a API espera para recomendar esse jogo. */
export const catalogRef = (game: CatalogGame): GameRefInput =>
  game.source === 'igdb' ? { kind: 'catalog', igdbId: game.igdbId } : { kind: 'steam', steamAppId: game.steamAppId };

/** Miniatura na lista de resultados. */
export const catalogThumb = (game: CatalogGame) =>
  game.source === 'igdb'
    ? game.coverImageId
      ? igdbCoverUrl(game.coverImageId, 'cover_small_2x')
      : null
    : steamCoverUrl(game.steamAppId, 'small');

/** O que pedir à API para listar capas de um jogo. */
export type CoverLookup = { igdbId?: number; steamAppId?: number; title: string };

export const lookupForCatalog = (game: CatalogGame): CoverLookup =>
  game.source === 'igdb' ? { igdbId: game.igdbId, title: game.title } : { steamAppId: game.steamAppId, title: game.title };

/** Jogo já recomendado: IGDB pelo ID dele; Steam pelo ID da Steam; manual só pelo título. */
export const lookupForRec = (game: Rec['game']): CoverLookup => {
  if (game.source === 'igdb' && game.igdbId !== null) return { igdbId: game.igdbId, title: game.title };
  if (game.source === 'steam' && game.steamAppId !== null) return { steamAppId: game.steamAppId, title: game.title };
  return { title: game.title };
};

export const hasCatalogCovers = (lookup: CoverLookup) => lookup.igdbId !== undefined || lookup.steamAppId !== undefined;
