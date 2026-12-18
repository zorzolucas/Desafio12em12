import { and, eq } from 'drizzle-orm';
import { AppError } from '@12for12/shared';
import { panelMembers, panels, type Database } from '@12for12/db';
import type { GameCatalog, Logger, ObjectStorage, SteamStore } from '../ports.ts';

/** Quem está chamando. null = sem sessão. */
export type Actor = { userId: string; emailVerified: boolean } | null;

export type Role = 'owner' | 'participant' | 'visitor';

export type Panel = typeof panels.$inferSelect;

export type DomainDeps = {
  db: Database;
  /** IGDB; null quando as chaves da Twitch não estão configuradas. */
  catalog: GameCatalog | null;
  /** Loja da Steam, sem chave. */
  steam: SteamStore;
  storage: ObjectStorage;
  log: Logger;
  now?: () => Date;
};

export const now = (deps: Pick<DomainDeps, 'now'>) => (deps.now ? deps.now() : new Date());

export function requireUser(actor: Actor): NonNullable<Actor> {
  if (!actor) throw new AppError('UNAUTHENTICATED', 'Entre para continuar');
  return actor;
}

export function requireVerified(actor: Actor): NonNullable<Actor> {
  const a = requireUser(actor);
  if (!a.emailVerified) throw new AppError('EMAIL_NOT_VERIFIED', 'Verifique seu e-mail para participar');
  return a;
}

export async function findPanel(db: Database, panelId: string): Promise<Panel> {
  const [panel] = await db.select().from(panels).where(eq(panels.id, panelId)).limit(1);
  if (!panel) throw new AppError('NOT_FOUND', 'Painel não encontrado');
  return panel;
}

/**
 * Trava a linha do painel até o fim da transação. Toda escrita nas
 * recomendações de um painel passa por aqui, o que serializa as validações.
 */
export async function lockPanel(tx: Database, panelId: string): Promise<Panel> {
  const [panel] = await tx.select().from(panels).where(eq(panels.id, panelId)).for('update');
  if (!panel) throw new AppError('NOT_FOUND', 'Painel não encontrado');
  return panel;
}

/**
 * Visitante = sem sessão, sem e-mail verificado, banido ou fora do painel.
 * O dono não precisa de linha em panel_members.
 */
export async function resolveRole(db: Database, panel: Panel, actor: Actor): Promise<Role> {
  if (!actor) return 'visitor';
  if (panel.ownerId === actor.userId) return 'owner';
  if (!actor.emailVerified) return 'visitor';
  const [membership] = await db
    .select({ bannedAt: panelMembers.bannedAt })
    .from(panelMembers)
    .where(and(eq(panelMembers.panelId, panel.id), eq(panelMembers.userId, actor.userId)))
    .limit(1);
  if (!membership || membership.bannedAt) return 'visitor';
  return 'participant';
}

export function requireOwner(role: Role) {
  if (role !== 'owner') throw new AppError('FORBIDDEN', 'Só o dono do painel pode fazer isso');
}

export function requireMember(role: Role) {
  if (role === 'visitor') throw new AppError('FORBIDDEN', 'Só participantes do painel podem fazer isso');
}

/** Apaga arquivos depois do commit. Falha vira log, não erro para o usuário. */
export async function deleteObjectsAfterCommit(deps: Pick<DomainDeps, 'storage' | 'log'>, keys: string[]) {
  if (keys.length === 0) return;
  try {
    await deps.storage.delete(keys);
  } catch (error) {
    deps.log.error('Falha ao apagar arquivos no armazenamento', { keys, error });
  }
}

/** Código e constraint de um erro do Postgres, com ou sem o wrapper do Drizzle. */
export function pgError(error: unknown): { code?: string; constraint?: string } {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth++) {
    const e = current as { code?: unknown; constraint?: unknown; constraint_name?: unknown; cause?: unknown };
    if (typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code)) {
      const constraint = typeof e.constraint === 'string' ? e.constraint : typeof e.constraint_name === 'string' ? e.constraint_name : undefined;
      return { code: e.code, constraint };
    }
    current = e.cause;
  }
  return {};
}
