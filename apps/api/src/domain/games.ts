import { asc, eq, inArray, sql } from 'drizzle-orm';
import { AppError, normalizeTitle, type GameRefInput } from '@12for12/shared';
import { games, recommendations, type Database } from '@12for12/db';
import type { CatalogGame } from '../ports.ts';
import type { DomainDeps } from './context.ts';

export type Game = typeof games.$inferSelect;

export type PanelEntry = {
  recId: string;
  authorId: string | null;
  gameId: string;
  source: Game['source'];
  igdbId: number | null;
  steamAppId: number | null;
  normalizedTitle: string;
  position: number;
  coverSource: (typeof recommendations.$inferSelect)['coverSource'];
  coverRef: string | null;
};

/** Busca no catálogo (IGDB ou Steam) fora da transação, porque é rede. Lança GAME_NOT_FOUND. */
export async function fetchCatalogGame(
  deps: Pick<DomainDeps, 'catalog' | 'steam'>,
  ref: GameRefInput,
): Promise<CatalogGame | null> {
  switch (ref.kind) {
    case 'manual':
      return null;
    case 'steam': {
      const game = await deps.steam.getByAppId(ref.steamAppId);
      if (!game) throw new AppError('GAME_NOT_FOUND', 'Esse jogo não foi encontrado na Steam');
      return game;
    }
    case 'catalog': {
      if (!deps.catalog) throw new AppError('UPSTREAM_UNAVAILABLE', 'Catálogo de jogos não configurado');
      const game = await deps.catalog.getById(ref.igdbId);
      if (!game) throw new AppError('GAME_NOT_FOUND', 'Jogo não encontrado no catálogo');
      return game;
    }
  }
}

/**
 * Catálogo: uma linha por jogo, compartilhada entre painéis (upsert pelo ID do IGDB
 * ou da Steam). Manual: uma linha nova por recomendação.
 */
export async function resolveGame(tx: Database, ref: GameRefInput, catalogGame: CatalogGame | null): Promise<Game> {
  if (ref.kind === 'manual') {
    const [game] = await tx
      .insert(games)
      .values({ source: 'manual', title: ref.title, normalizedTitle: normalizeTitle(ref.title) })
      .returning();
    return game!;
  }
  if (!catalogGame) throw new AppError('GAME_NOT_FOUND', 'Jogo não encontrado no catálogo');

  if (catalogGame.source === 'steam') {
    const values = {
      source: 'steam' as const,
      steamAppId: catalogGame.steamAppId,
      title: catalogGame.title,
      normalizedTitle: normalizeTitle(catalogGame.title),
      releaseYear: catalogGame.releaseYear,
    };
    const [game] = await tx
      .insert(games)
      .values(values)
      .onConflictDoUpdate({
        target: games.steamAppId,
        // Precisa repetir o predicado do índice parcial games_steam_app_id_unique.
        targetWhere: sql`igdb_id is null`,
        set: { title: values.title, normalizedTitle: values.normalizedTitle, releaseYear: values.releaseYear },
      })
      .returning();
    return game!;
  }

  const values = {
    source: 'igdb' as const,
    igdbId: catalogGame.igdbId,
    title: catalogGame.title,
    normalizedTitle: normalizeTitle(catalogGame.title),
    igdbCoverImageId: catalogGame.coverImageId,
    steamAppId: catalogGame.steamAppId,
    igdbPlatformIds: catalogGame.platformIds,
    releaseYear: catalogGame.releaseYear,
  };
  const [game] = await tx
    .insert(games)
    .values(values)
    .onConflictDoUpdate({
      target: games.igdbId,
      set: {
        title: values.title,
        normalizedTitle: values.normalizedTitle,
        igdbCoverImageId: values.igdbCoverImageId,
        steamAppId: values.steamAppId,
        igdbPlatformIds: values.igdbPlatformIds,
        releaseYear: values.releaseYear,
      },
    })
    .returning();
  return game!;
}

export async function loadPanelEntries(tx: Database, panelId: string): Promise<PanelEntry[]> {
  return tx
    .select({
      recId: recommendations.id,
      authorId: recommendations.authorId,
      gameId: recommendations.gameId,
      source: games.source,
      igdbId: games.igdbId,
      steamAppId: games.steamAppId,
      normalizedTitle: games.normalizedTitle,
      position: recommendations.position,
      coverSource: recommendations.coverSource,
      coverRef: recommendations.coverRef,
    })
    .from(recommendations)
    .innerJoin(games, eq(games.id, recommendations.gameId))
    .where(eq(recommendations.panelId, panelId))
    .orderBy(asc(recommendations.position));
}

/**
 * Quando dois jogos são "o mesmo" num painel:
 * - mesma linha em games (mesmo ID do IGDB, ou mesmo ID da Steam);
 * - manual com qualquer outro: mesmo título normalizado, nos dois sentidos;
 * - Steam com IGDB: mesmo ID da Steam; se o jogo do IGDB não tiver ID da Steam,
 *   cai no título normalizado.
 * Dois jogos do IGDB com o mesmo título (um remake, por exemplo) continuam diferentes.
 */
export function assertNotDuplicate(
  entries: PanelEntry[],
  game: Pick<Game, 'id' | 'source' | 'steamAppId' | 'normalizedTitle'>,
  ignoreRecId: string | null,
) {
  for (const entry of entries) {
    if (entry.recId === ignoreRecId) continue;
    if (entry.gameId === game.id || sameGame(entry, game)) {
      throw new AppError('DUPLICATE_GAME', 'Esse jogo já foi recomendado neste painel');
    }
  }
}

type Comparable = Pick<Game, 'source' | 'steamAppId' | 'normalizedTitle'>;

function sameGame(a: Comparable, b: Comparable): boolean {
  const sameTitle = a.normalizedTitle === b.normalizedTitle;
  if (a.source === 'manual' || b.source === 'manual') return sameTitle;
  if (a.source === b.source) return false; // mesmo catálogo: só pela linha (ID)
  // Um é Steam, o outro IGDB.
  const igdb = a.source === 'igdb' ? a : b;
  const steam = a.source === 'steam' ? a : b;
  if (igdb.steamAppId !== null) return igdb.steamAppId === steam.steamAppId;
  return sameTitle;
}

/** Jogos manuais não são compartilhados: somem junto com a recomendação. */
export async function deleteManualGames(tx: Database, gameIds: string[]) {
  if (gameIds.length === 0) return;
  const manual = await tx
    .select({ id: games.id, source: games.source })
    .from(games)
    .where(inArray(games.id, gameIds));
  const ids = manual.filter((g) => g.source === 'manual').map((g) => g.id);
  if (ids.length > 0) await tx.delete(games).where(inArray(games.id, ids));
}

export const uploadKeys = (entries: Pick<PanelEntry, 'coverSource' | 'coverRef'>[]) =>
  entries.filter((e) => e.coverSource === 'upload' && e.coverRef).map((e) => e.coverRef!);
