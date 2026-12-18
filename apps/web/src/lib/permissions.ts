// Espelho da matriz de permissões da API, só para mostrar ou esconder ações.
// Quem decide de verdade é o servidor.
import type { Me, PanelData, Rec } from './queries.ts';

type Viewer = Pick<Me, 'id' | 'emailVerified'> | null;

export const isOwner = (panel: PanelData) => panel.viewer.role === 'owner';
export const isMember = (panel: PanelData) => panel.viewer.role !== 'visitor';

export function canRecommend(panel: PanelData, me: Viewer): boolean {
  if (!me || panel.viewer.role !== 'participant') return false;
  if (panel.status === 'finished' || panel.slotsLeft <= 0) return false;
  return !panel.recommendations.some((r) => r.author?.id === me.id);
}

/** Trocar jogo ou capa, ou apagar a recomendação. */
export function canEditContent(panel: PanelData, rec: Rec, me: Viewer): boolean {
  if (!me) return false;
  if (panel.viewer.role === 'owner') return panel.status !== 'finished';
  const isAuthor = panel.viewer.role === 'participant' && rec.author?.id === me.id;
  if (!isAuthor) return false;
  if (panel.status === 'collecting') return true;
  return panel.status === 'in_progress' && rec.status === 'not_started';
}

export const canEditProgress = (panel: PanelData) => isOwner(panel) && panel.status !== 'collecting';

/** Por que o autor não pode mais mexer (para explicar em vez de esconder). */
export function contentLockReason(panel: PanelData, rec: Rec, me: Viewer): string | null {
  if (!me || rec.author?.id !== me.id || panel.viewer.role !== 'participant') return null;
  if (panel.status === 'finished') return 'O desafio foi encerrado.';
  if (panel.status === 'in_progress' && rec.status !== 'not_started') {
    return 'O dono já começou a jogar, então a recomendação ficou fixa.';
  }
  return null;
}
