import { asc, eq, inArray } from 'drizzle-orm';
import { AppError, normalizeTitle, type GameRefInput } from '@12for12/shared';
import { games, recommendations, type Database } from '@12for12/db';
import type { CatalogGame, GameCatalog } from '../ports.ts';

export type Game = typeof games.$inferSelect;

export type PanelEntry = {
  recId: string;
  authorId: string | null;
  gameId: string;
  source: Game['source'];
  normalizedTitle: string;
  position: number;
  coverSource: (typeof recommendations.$inferSelect)['coverSource'];
  coverRef: string | null;
};

/** Busca no catálogo fora da transação (é rede). Lança GAME_NOT_FOUND. */
export async function fetchCatalogGame(catalog: GameCatalog, ref: GameRefInput): Promise<CatalogGame | null> {
  if (ref.kind !== 'catalog') return null;
  const game = await catalog.getById(ref.igdbId);
  if (!game) throw new AppError('GAME_NOT_FOUND', 'Jogo não encontrado no catálogo');
  return game;
}

/** Jogos do catálogo: upsert pela chave do IGDB. Manual: uma linha nova por recomendação. */
export async function resolveGame(tx: Database, ref: GameRefInput, catalogGame: CatalogGame | null): Promise<Game> {
  if (ref.kind === 'manual') {
    const [game] = await tx
      .insert(games)
      .values({ source: 'manual', title: ref.title, normalizedTitle: normalizeTitle(ref.title) })
      .returning();
    return game!;
  }
  if (!catalogGame) throw new AppError('GAME_NOT_FOUND', 'Jogo não encontrado no catálogo');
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
 * Catálogo com catálogo: mesmo jogo (mesmo ID do IGDB, logo mesma linha em games).
 * Manual com qualquer jogo: mesmo título normalizado, nos dois sentidos.
 */
export function assertNotDuplicate(entries: PanelEntry[], game: Game, ignoreRecId: string | null) {
  for (const entry of entries) {
    if (entry.recId === ignoreRecId) continue;
    const sameGame = entry.gameId === game.id;
    const titleClash =
      (game.source === 'manual' || entry.source === 'manual') && entry.normalizedTitle === game.normalizedTitle;
    if (sameGame || titleClash) {
      throw new AppError('DUPLICATE_GAME', 'Esse jogo já foi recomendado neste painel');
    }
  }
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
