import { and, eq, inArray } from 'drizzle-orm';
import {
  AppError,
  MAX_RECOMMENDATIONS,
  type CreateRecommendationInput,
  type ProgressInput,
  type UpdateRecommendationInput,
} from '@12for12/shared';
import { comments, games, platforms, recommendations, type Database } from '@12for12/db';
import {
  deleteObjectsAfterCommit,
  findPanel,
  lockPanel,
  now,
  pgError,
  requireOwner,
  requireVerified,
  resolveRole,
  type Actor,
  type DomainDeps,
  type Panel,
  type Role,
} from './context.ts';
import { defaultCover, validateExternalCover, type Cover } from './covers.ts';
import {
  assertNotDuplicate,
  deleteManualGames,
  fetchCatalogGame,
  loadPanelEntries,
  resolveGame,
  uploadKeys,
} from './games.ts';

export type Recommendation = typeof recommendations.$inferSelect;

async function findRecommendation(db: Database, recId: string): Promise<Recommendation> {
  const [rec] = await db.select().from(recommendations).where(eq(recommendations.id, recId)).limit(1);
  if (!rec) throw new AppError('NOT_FOUND', 'Recomendação não encontrada');
  return rec;
}

/** Recarrega a recomendação já com o painel travado. */
async function lockRecommendation(tx: Database, recId: string) {
  const { panelId } = await findRecommendation(tx, recId);
  const panel = await lockPanel(tx, panelId);
  const rec = await findRecommendation(tx, recId);
  return { panel, rec };
}

/**
 * Trocar jogo/capa ou apagar:
 * - dono: Coletando e Em andamento;
 * - autor: Coletando; Em andamento só enquanto o jogo está "não iniciado".
 */
function assertCanEditContent(role: Role, panel: Panel, rec: Recommendation, actor: NonNullable<Actor>) {
  if (role === 'owner') {
    if (panel.status === 'finished') throw new AppError('PHASE_LOCKED', 'O painel está encerrado');
    return;
  }
  const isAuthor = role === 'participant' && rec.authorId === actor.userId;
  if (!isAuthor) throw new AppError('FORBIDDEN', 'Só o autor ou o dono podem mudar esta recomendação');
  if (panel.status === 'finished') throw new AppError('PHASE_LOCKED', 'O painel está encerrado');
  if (panel.status === 'in_progress' && rec.status !== 'not_started') {
    throw new AppError('PHASE_LOCKED', 'O dono já começou a jogar este jogo');
  }
}

function translateUniqueViolation(error: unknown): never {
  const { code, constraint } = pgError(error);
  if (code === '23505' && constraint === 'rec_panel_author_uq') {
    throw new AppError('ALREADY_RECOMMENDED', 'Você já recomendou um jogo neste painel');
  }
  if (code === '23505' && constraint === 'rec_panel_game_uq') {
    throw new AppError('DUPLICATE_GAME', 'Esse jogo já foi recomendado neste painel');
  }
  throw error;
}

export async function createRecommendation(
  deps: DomainDeps,
  actor: Actor,
  panelId: string,
  input: CreateRecommendationInput,
): Promise<Recommendation> {
  const user = requireVerified(actor);
  const catalogGame = await fetchCatalogGame(deps.catalog, input.game);

  try {
    return await deps.db.transaction(async (tx) => {
      const panel = await lockPanel(tx, panelId);
      const role = await resolveRole(tx, panel, user);
      if (role === 'owner') throw new AppError('OWNER_CANNOT_RECOMMEND', 'O dono não recomenda no próprio painel');
      if (role !== 'participant') throw new AppError('FORBIDDEN', 'Entre no painel pelo link para recomendar');
      if (panel.status === 'finished') throw new AppError('PHASE_LOCKED', 'O painel está encerrado');

      const entries = await loadPanelEntries(tx, panel.id);
      if (entries.length >= MAX_RECOMMENDATIONS) throw new AppError('PANEL_FULL', 'O painel já tem 12 jogos');
      if (entries.some((e) => e.authorId === user.userId)) {
        throw new AppError('ALREADY_RECOMMENDED', 'Você já recomendou um jogo neste painel');
      }

      const game = await resolveGame(tx, input.game, catalogGame);
      assertNotDuplicate(entries, game, null);
      const cover = input.cover ? validateExternalCover(input.cover, game) : defaultCover(game);
      const position = entries.reduce((max, e) => Math.max(max, e.position), -1) + 1;

      const [rec] = await tx
        .insert(recommendations)
        .values({
          panelId: panel.id,
          authorId: user.userId,
          gameId: game.id,
          position,
          coverSource: cover?.source ?? null,
          coverRef: cover?.ref ?? null,
        })
        .returning();
      return rec!;
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    translateUniqueViolation(error);
  }
}

export async function updateRecommendation(
  deps: DomainDeps,
  actor: Actor,
  recId: string,
  input: UpdateRecommendationInput,
): Promise<Recommendation> {
  const user = requireVerified(actor);
  const catalogGame = input.game ? await fetchCatalogGame(deps.catalog, input.game) : null;

  let staleKeys: string[] = [];
  let updated: Recommendation;
  try {
    updated = await deps.db.transaction(async (tx) => {
      const { panel, rec } = await lockRecommendation(tx, recId);
      const role = await resolveRole(tx, panel, user);
      assertCanEditContent(role, panel, rec, user);

      const entries = await loadPanelEntries(tx, panel.id);
      const current = entries.find((e) => e.recId === rec.id)!;
      let gameId = rec.gameId;
      let cover: Cover | null = rec.coverSource && rec.coverRef ? { source: rec.coverSource, ref: rec.coverRef } : null;

      if (input.game) {
        const game = await resolveGame(tx, input.game, catalogGame);
        assertNotDuplicate(entries, game, rec.id);
        if (game.id !== rec.gameId) {
          gameId = game.id;
          // Jogo novo pede capa nova; a explícita, se vier, vale mais abaixo.
          cover = defaultCover(game);
        }
        if (input.cover) cover = validateExternalCover(input.cover, game);
      } else if (input.cover) {
        const [game] = await tx.select().from(games).where(eq(games.id, rec.gameId)).limit(1);
        cover = validateExternalCover(input.cover, game!);
      }

      if (current.coverSource === 'upload' && current.coverRef && cover?.ref !== current.coverRef) {
        staleKeys = [current.coverRef];
      }

      const [row] = await tx
        .update(recommendations)
        .set({
          gameId,
          coverSource: cover?.source ?? null,
          coverRef: cover?.ref ?? null,
          ...(role === 'owner' ? { ownerEditedAt: now(deps) } : {}),
        })
        .where(eq(recommendations.id, rec.id))
        .returning();

      if (gameId !== rec.gameId) await deleteManualGames(tx, [rec.gameId]);
      return row!;
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    translateUniqueViolation(error);
  }

  await deleteObjectsAfterCommit(deps, staleKeys);
  return updated;
}

/** Confere permissão antes de gastar CPU com o processamento da imagem. */
export async function assertCanChangeCover(deps: DomainDeps, actor: Actor, recId: string) {
  const user = requireVerified(actor);
  const rec = await findRecommendation(deps.db, recId);
  const panel = await findPanel(deps.db, rec.panelId);
  const role = await resolveRole(deps.db, panel, user);
  assertCanEditContent(role, panel, rec, user);
}

/**
 * Grava uma capa já enviada ao armazenamento. Se a permissão mudou no meio do
 * caminho, apaga o arquivo novo; se deu certo, apaga o antigo.
 */
export async function setUploadedCover(
  deps: DomainDeps,
  actor: Actor,
  recId: string,
  key: string,
): Promise<Recommendation> {
  const user = requireVerified(actor);
  let staleKeys: string[] = [];
  let updated: Recommendation;
  try {
    updated = await deps.db.transaction(async (tx) => {
      const { panel, rec } = await lockRecommendation(tx, recId);
      const role = await resolveRole(tx, panel, user);
      assertCanEditContent(role, panel, rec, user);
      if (rec.coverSource === 'upload' && rec.coverRef) staleKeys = [rec.coverRef];
      const [row] = await tx
        .update(recommendations)
        .set({
          coverSource: 'upload',
          coverRef: key,
          ...(role === 'owner' ? { ownerEditedAt: now(deps) } : {}),
        })
        .where(eq(recommendations.id, rec.id))
        .returning();
      return row!;
    });
  } catch (error) {
    await deleteObjectsAfterCommit(deps, [key]);
    throw error;
  }
  await deleteObjectsAfterCommit(deps, staleKeys);
  return updated;
}

export async function removeRecommendation(deps: DomainDeps, actor: Actor, recId: string): Promise<void> {
  const user = requireVerified(actor);
  const keys = await deps.db.transaction(async (tx) => {
    const { panel, rec } = await lockRecommendation(tx, recId);
    const role = await resolveRole(tx, panel, user);
    assertCanEditContent(role, panel, rec, user);
    await tx.delete(recommendations).where(eq(recommendations.id, rec.id));
    await deleteManualGames(tx, [rec.gameId]);
    return uploadKeys([rec]);
  });
  await deleteObjectsAfterCommit(deps, keys);
}

/** O dono manda a lista completa de IDs na nova ordem; posições viram 0..n-1. */
export async function reorderRecommendations(
  deps: DomainDeps,
  actor: Actor,
  panelId: string,
  orderedIds: string[],
): Promise<void> {
  const user = requireVerified(actor);
  await deps.db.transaction(async (tx) => {
    const panel = await lockPanel(tx, panelId);
    requireOwner(await resolveRole(tx, panel, user));
    const entries = await loadPanelEntries(tx, panel.id);
    const current = new Set(entries.map((e) => e.recId));
    const requested = new Set(orderedIds);
    const sameSet =
      requested.size === orderedIds.length &&
      requested.size === current.size &&
      [...requested].every((id) => current.has(id));
    if (!sameSet) throw new AppError('ORDER_MISMATCH', 'A lista não bate com as recomendações atuais');
    for (const [position, id] of orderedIds.entries()) {
      await tx.update(recommendations).set({ position }).where(eq(recommendations.id, id));
    }
  });
}

/** Progresso do dono: status, nota, resenha, horas e plataforma. Em andamento e Encerrado. */
export async function updateProgress(
  deps: DomainDeps,
  actor: Actor,
  recId: string,
  input: ProgressInput,
): Promise<Recommendation> {
  const user = requireVerified(actor);
  return deps.db.transaction(async (tx) => {
    const { panel, rec } = await lockRecommendation(tx, recId);
    requireOwner(await resolveRole(tx, panel, user));
    if (panel.status === 'collecting') {
      throw new AppError('PHASE_LOCKED', 'Comece o desafio para registrar o progresso');
    }

    const at = now(deps);
    const patch: Partial<typeof recommendations.$inferInsert> = {};
    const nextStatus = input.status ?? rec.status;
    const isDone = (s: Recommendation['status']) => s === 'completed' || s === 'dropped';

    if (input.status && input.status !== rec.status) {
      patch.status = input.status;
      if (input.status === 'not_started') {
        Object.assign(patch, { startedAt: null, finishedAt: null, rating: null, review: null });
      } else {
        if (!rec.startedAt) patch.startedAt = at;
        if (isDone(input.status) && !isDone(rec.status)) patch.finishedAt = at;
        if (input.status === 'playing') patch.finishedAt = null;
      }
    }

    const givesRating = input.rating !== undefined && input.rating !== null;
    const givesReview = input.review !== undefined && input.review !== null && input.review !== '';
    if (nextStatus === 'not_started' && (givesRating || givesReview)) {
      throw new AppError('VALIDATION', 'Nota e resenha exigem que o jogo tenha sido iniciado');
    }
    if (input.rating !== undefined && nextStatus !== 'not_started') patch.rating = input.rating;
    if (input.review !== undefined && nextStatus !== 'not_started') patch.review = input.review || null;
    if (input.minutesPlayed !== undefined) patch.minutesPlayed = input.minutesPlayed;
    if (input.platformId !== undefined) {
      if (input.platformId !== null) {
        const [platform] = await tx.select().from(platforms).where(eq(platforms.id, input.platformId)).limit(1);
        if (!platform) throw new AppError('VALIDATION', 'Plataforma desconhecida');
      }
      patch.platformId = input.platformId;
    }

    if (Object.keys(patch).length === 0) return rec;
    const [row] = await tx.update(recommendations).set(patch).where(eq(recommendations.id, rec.id)).returning();
    return row!;
  });
}

/** Usado no banimento: remove a recomendação e os comentários da pessoa no painel. */
export async function purgeUserFromPanel(tx: Database, panelId: string, userId: string): Promise<string[]> {
  const recs = await tx
    .select()
    .from(recommendations)
    .where(and(eq(recommendations.panelId, panelId), eq(recommendations.authorId, userId)));
  const panelRecIds = (
    await tx.select({ id: recommendations.id }).from(recommendations).where(eq(recommendations.panelId, panelId))
  ).map((r) => r.id);
  if (panelRecIds.length > 0) {
    await tx
      .delete(comments)
      .where(and(eq(comments.authorId, userId), inArray(comments.recommendationId, panelRecIds)));
  }
  if (recs.length > 0) {
    await tx.delete(recommendations).where(inArray(recommendations.id, recs.map((r) => r.id)));
    await deleteManualGames(tx, recs.map((r) => r.gameId));
  }
  return uploadKeys(recs);
}
