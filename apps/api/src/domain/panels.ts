import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { AppError } from '@12for12/shared';
import { panelMembers, panels, recommendations, user, type Database } from '@12for12/db';
import {
  deleteObjectsAfterCommit,
  findPanel,
  lockPanel,
  now,
  requireOwner,
  requireUser,
  requireVerified,
  resolveRole,
  type Actor,
  type DomainDeps,
  type Panel,
} from './context.ts';
import { deleteManualGames, uploadKeys } from './games.ts';
import { purgeUserFromPanel } from './recommendations.ts';
import { buildPanelView, type PanelView } from './views.ts';

const newInviteCode = () => nanoid(10);

export async function createPanel(deps: DomainDeps, actor: Actor, input: { title: string }): Promise<Panel> {
  const owner = requireVerified(actor);
  const [panel] = await deps.db
    .insert(panels)
    .values({ ownerId: owner.userId, title: input.title, inviteCode: newInviteCode() })
    .returning();
  return panel!;
}

export type PanelSummary = {
  id: string;
  title: string;
  status: Panel['status'];
  role: 'owner' | 'participant';
  owner: { handle: string };
  recommendationCount: number;
  createdAt: Date;
};

/** "Meus painéis": como dono e como participante não banido. */
export async function listMyPanels(deps: DomainDeps, actor: Actor): Promise<PanelSummary[]> {
  const me = requireUser(actor);
  const memberPanelIds = deps.db
    .select({ id: panelMembers.panelId })
    .from(panelMembers)
    .where(and(eq(panelMembers.userId, me.userId), isNull(panelMembers.bannedAt)));

  const rows = await deps.db
    .select({
      id: panels.id,
      title: panels.title,
      status: panels.status,
      ownerId: panels.ownerId,
      ownerHandle: user.handle,
      createdAt: panels.createdAt,
      recommendationCount: sql<number>`(select count(*)::int from ${recommendations} where ${recommendations.panelId} = ${panels.id})`,
    })
    .from(panels)
    .innerJoin(user, eq(user.id, panels.ownerId))
    .where(or(eq(panels.ownerId, me.userId), inArray(panels.id, memberPanelIds)))
    .orderBy(desc(panels.createdAt));

  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    status: r.status,
    role: r.ownerId === me.userId ? 'owner' : 'participant',
    owner: { handle: r.ownerHandle },
    recommendationCount: Number(r.recommendationCount),
    createdAt: r.createdAt,
  }));
}

/**
 * Abre o painel pelo link. Quem está logado, verificado e não é o dono vira
 * participante (operação idempotente; banido continua banido).
 */
export async function openPanelByCode(
  deps: DomainDeps,
  actor: Actor,
  code: string,
  uploadUrl: (key: string) => string,
): Promise<PanelView> {
  const [panel] = await deps.db.select().from(panels).where(eq(panels.inviteCode, code)).limit(1);
  if (!panel) throw new AppError('LINK_EXPIRED', 'Link expirado ou inválido');

  if (actor && actor.emailVerified && actor.userId !== panel.ownerId) {
    await deps.db
      .insert(panelMembers)
      .values({ panelId: panel.id, userId: actor.userId })
      .onConflictDoNothing();
  }

  const role = await resolveRole(deps.db, panel, actor);
  return buildPanelView(deps.db, panel, role, uploadUrl);
}

/** Acesso por ID: só dono e participantes. Para os demais o painel "não existe". */
export async function getPanel(
  deps: DomainDeps,
  actor: Actor,
  panelId: string,
  uploadUrl: (key: string) => string,
): Promise<PanelView> {
  requireUser(actor);
  const panel = await findPanel(deps.db, panelId);
  const role = await resolveRole(deps.db, panel, actor);
  if (role === 'visitor') throw new AppError('NOT_FOUND', 'Painel não encontrado');
  return buildPanelView(deps.db, panel, role, uploadUrl);
}

/** Título e fase. As datas guardam a primeira entrada em cada fase. */
export async function updatePanel(
  deps: DomainDeps,
  actor: Actor,
  panelId: string,
  input: { title?: string; status?: Panel['status'] },
): Promise<Panel> {
  const me = requireVerified(actor);
  return deps.db.transaction(async (tx) => {
    const panel = await lockPanel(tx, panelId);
    requireOwner(await resolveRole(tx, panel, me));
    const at = now(deps);
    const patch: Partial<typeof panels.$inferInsert> = {};
    if (input.title !== undefined) patch.title = input.title;
    if (input.status !== undefined && input.status !== panel.status) {
      patch.status = input.status;
      if (input.status === 'in_progress' && !panel.startedAt) patch.startedAt = at;
      if (input.status === 'finished' && !panel.finishedAt) patch.finishedAt = at;
    }
    if (Object.keys(patch).length === 0) return panel;
    const [row] = await tx.update(panels).set(patch).where(eq(panels.id, panel.id)).returning();
    return row!;
  });
}

export async function rotateInviteCode(deps: DomainDeps, actor: Actor, panelId: string): Promise<string> {
  const me = requireVerified(actor);
  const panel = await findPanel(deps.db, panelId);
  requireOwner(await resolveRole(deps.db, panel, me));
  const inviteCode = newInviteCode();
  await deps.db.update(panels).set({ inviteCode }).where(eq(panels.id, panel.id));
  return inviteCode;
}

/** Apaga painéis e devolve as chaves de capas enviadas, para apagar depois do commit. */
async function deletePanelsInTx(tx: Database, panelIds: string[]): Promise<string[]> {
  if (panelIds.length === 0) return [];
  const recs = await tx
    .select({ gameId: recommendations.gameId, coverSource: recommendations.coverSource, coverRef: recommendations.coverRef })
    .from(recommendations)
    .where(inArray(recommendations.panelId, panelIds));
  await tx.delete(panels).where(inArray(panels.id, panelIds)); // cascata: recomendações, comentários, participações
  await deleteManualGames(tx, recs.map((r) => r.gameId));
  return uploadKeys(recs);
}

export async function deletePanel(
  deps: DomainDeps,
  actor: Actor,
  panelId: string,
  confirmTitle: string,
): Promise<void> {
  const me = requireVerified(actor);
  const keys = await deps.db.transaction(async (tx) => {
    const panel = await lockPanel(tx, panelId);
    requireOwner(await resolveRole(tx, panel, me));
    if (confirmTitle.trim() !== panel.title) {
      throw new AppError('TITLE_MISMATCH', 'Digite o título do painel exatamente como ele está');
    }
    return deletePanelsInTx(tx, [panel.id]);
  });
  await deleteObjectsAfterCommit(deps, keys);
}

/** Exclusão de conta: apaga os painéis da pessoa. Chamado pelo hook do Better Auth. */
export async function deleteOwnedPanels(deps: DomainDeps, userId: string): Promise<void> {
  const keys = await deps.db.transaction(async (tx) => {
    const owned = await tx.select({ id: panels.id }).from(panels).where(eq(panels.ownerId, userId));
    return deletePanelsInTx(tx, owned.map((p) => p.id));
  });
  await deleteObjectsAfterCommit(deps, keys);
}

export type MemberView = { userId: string; handle: string; joinedAt: Date; bannedAt: Date | null };

export async function listMembers(deps: DomainDeps, actor: Actor, panelId: string): Promise<MemberView[]> {
  const me = requireVerified(actor);
  const panel = await findPanel(deps.db, panelId);
  requireOwner(await resolveRole(deps.db, panel, me));
  return deps.db
    .select({
      userId: panelMembers.userId,
      handle: user.handle,
      joinedAt: panelMembers.joinedAt,
      bannedAt: panelMembers.bannedAt,
    })
    .from(panelMembers)
    .innerJoin(user, eq(user.id, panelMembers.userId))
    .where(eq(panelMembers.panelId, panel.id))
    .orderBy(panelMembers.joinedAt);
}

/** Banir: marca banned_at e tira a recomendação e os comentários da pessoa do painel. */
export async function banMember(deps: DomainDeps, actor: Actor, panelId: string, userId: string): Promise<void> {
  const me = requireVerified(actor);
  const keys = await deps.db.transaction(async (tx) => {
    const panel = await lockPanel(tx, panelId);
    requireOwner(await resolveRole(tx, panel, me));
    if (userId === panel.ownerId) throw new AppError('VALIDATION', 'O dono não pode banir a si mesmo');
    const [member] = await tx
      .update(panelMembers)
      .set({ bannedAt: now(deps) })
      .where(and(eq(panelMembers.panelId, panel.id), eq(panelMembers.userId, userId)))
      .returning();
    if (!member) throw new AppError('NOT_FOUND', 'Essa pessoa não participa do painel');
    return purgeUserFromPanel(tx, panel.id, userId);
  });
  await deleteObjectsAfterCommit(deps, keys);
}

/** Usado pelas rotas de comentários e de capas: resolve painel e papel a partir da recomendação. */
export async function panelAccessForRecommendation(db: Database, actor: Actor, recId: string) {
  const [rec] = await db.select().from(recommendations).where(eq(recommendations.id, recId)).limit(1);
  if (!rec) throw new AppError('NOT_FOUND', 'Recomendação não encontrada');
  const panel = await findPanel(db, rec.panelId);
  const role = await resolveRole(db, panel, actor);
  return { rec, panel, role };
}
