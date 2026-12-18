import { asc, eq } from 'drizzle-orm';
import { AppError } from '@12for12/shared';
import { comments, user } from '@12for12/db';
import { now, requireMember, requireVerified, type Actor, type DomainDeps } from './context.ts';
import { panelAccessForRecommendation } from './panels.ts';

export type CommentView = {
  id: string;
  /** null = usuário removido. */
  author: { id: string; handle: string } | null;
  body: string;
  createdAt: Date;
  editedAt: Date | null;
};

/** A conversa só aparece para dono e participantes. */
export async function listComments(deps: DomainDeps, actor: Actor, recId: string): Promise<CommentView[]> {
  const { role } = await panelAccessForRecommendation(deps.db, actor, recId);
  requireMember(role);
  const rows = await deps.db
    .select({ comment: comments, handle: user.handle })
    .from(comments)
    .leftJoin(user, eq(user.id, comments.authorId))
    .where(eq(comments.recommendationId, recId))
    .orderBy(asc(comments.createdAt), asc(comments.id));
  return rows.map(({ comment, handle }) => ({
    id: comment.id,
    author: comment.authorId && handle ? { id: comment.authorId, handle } : null,
    body: comment.body,
    createdAt: comment.createdAt,
    editedAt: comment.editedAt,
  }));
}

export async function createComment(deps: DomainDeps, actor: Actor, recId: string, body: string) {
  const me = requireVerified(actor);
  const { role } = await panelAccessForRecommendation(deps.db, me, recId);
  requireMember(role);
  const [row] = await deps.db
    .insert(comments)
    .values({ recommendationId: recId, authorId: me.userId, body })
    .returning();
  return row!;
}

async function findComment(deps: DomainDeps, commentId: string) {
  const [comment] = await deps.db.select().from(comments).where(eq(comments.id, commentId)).limit(1);
  if (!comment) throw new AppError('NOT_FOUND', 'Comentário não encontrado');
  return comment;
}

/** Só quem escreveu edita. */
export async function editComment(deps: DomainDeps, actor: Actor, commentId: string, body: string) {
  const me = requireVerified(actor);
  const comment = await findComment(deps, commentId);
  if (comment.authorId !== me.userId) throw new AppError('FORBIDDEN', 'Só quem escreveu pode editar');
  const { role } = await panelAccessForRecommendation(deps.db, me, comment.recommendationId);
  requireMember(role);
  const [row] = await deps.db
    .update(comments)
    .set({ body, editedAt: now(deps) })
    .where(eq(comments.id, comment.id))
    .returning();
  return row!;
}

/** Quem escreveu ou o dono do painel apagam. */
export async function deleteComment(deps: DomainDeps, actor: Actor, commentId: string) {
  const me = requireVerified(actor);
  const comment = await findComment(deps, commentId);
  const { role } = await panelAccessForRecommendation(deps.db, me, comment.recommendationId);
  const isAuthor = comment.authorId === me.userId && role !== 'visitor';
  if (!isAuthor && role !== 'owner') throw new AppError('FORBIDDEN', 'Você não pode apagar este comentário');
  await deps.db.delete(comments).where(eq(comments.id, comment.id));
}
