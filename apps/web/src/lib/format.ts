import type { GameStatus, PanelStatus } from '@12for12/shared';

export const statusLabel: Record<GameStatus, string> = {
  not_started: 'Não iniciado',
  playing: 'Jogando',
  completed: 'Zerado',
  dropped: 'Abandonado',
};

export const phaseLabel: Record<PanelStatus, string> = {
  collecting: 'Coletando',
  in_progress: 'Em andamento',
  finished: 'Encerrado',
};

export const phaseHint: Record<PanelStatus, string> = {
  collecting: 'Os amigos estão escolhendo os jogos.',
  in_progress: 'O desafio começou. Vagas vazias continuam abertas.',
  finished: 'Desafio encerrado. As recomendações não mudam mais.',
};

const hoursFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

/** 750 -> "12,5 h" */
export function formatHours(minutes: number | null | undefined): string | null {
  if (minutes === null || minutes === undefined) return null;
  return `${hoursFormat.format(minutes / 60)} h`;
}

/** "12,5" ou "12.5" -> 750. Vazio -> null. Inválido -> undefined. */
export function parseHours(input: string): number | null | undefined {
  const value = input.trim().replace(',', '.');
  if (value === '') return null;
  if (!/^\d+(\.\d+)?$/.test(value)) return undefined;
  return Math.round(Number(value) * 60);
}

/** Meias-estrelas (0–10) -> "3,5 de 5 estrelas" */
export function ratingText(rating: number): string {
  const stars = rating / 2;
  return `${hoursFormat.format(stars)} de 5 estrela${stars === 1 ? '' : 's'}`;
}

const dateFormat = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' });
const dateTimeFormat = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

export const formatDate = (iso: string) => dateFormat.format(new Date(iso));
export const formatDateTime = (iso: string) => dateTimeFormat.format(new Date(iso));
