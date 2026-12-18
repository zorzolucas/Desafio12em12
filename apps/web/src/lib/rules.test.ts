import { describe, expect, it } from 'vitest';
import { makePanel, makeRec, me } from '../test-fixtures.ts';
import { formatHours, parseHours, ratingText } from './format.ts';
import { canEditContent, canEditProgress, canRecommend, contentLockReason } from './permissions.ts';

describe('horas e nota', () => {
  it('converte horas digitadas em minutos', () => {
    expect(parseHours('12,5')).toBe(750);
    expect(parseHours('12.5')).toBe(750);
    expect(parseHours(' 3 ')).toBe(180);
    expect(parseHours('')).toBeNull();
    expect(parseHours('doze')).toBeUndefined();
    expect(parseHours('-1')).toBeUndefined();
  });

  it('formata minutos e meias-estrelas', () => {
    expect(formatHours(750)).toBe('12,5 h');
    expect(formatHours(null)).toBeNull();
    expect(ratingText(7)).toBe('3,5 de 5 estrelas');
    expect(ratingText(2)).toBe('1 de 5 estrela');
    expect(ratingText(0)).toBe('0 de 5 estrelas');
  });
});

describe('permissões no front', () => {
  it('recomendar: participante sem recomendação, com vaga e painel aberto', () => {
    const viewer = me();
    expect(canRecommend(makePanel(), viewer)).toBe(true);
    expect(canRecommend(makePanel({ recommendations: [makeRec({ authorId: viewer.id })] }), viewer)).toBe(false);
    expect(canRecommend(makePanel({ status: 'finished' }), viewer)).toBe(false);
    expect(canRecommend(makePanel({ slotsLeft: 0 }), viewer)).toBe(false);
    expect(canRecommend(makePanel({ viewer: { role: 'owner' } }), viewer)).toBe(false);
    expect(canRecommend(makePanel({ viewer: { role: 'visitor' } }), null)).toBe(false);
  });

  it('autor edita enquanto coleta; em andamento só antes de o dono começar', () => {
    const viewer = me();
    const rec = makeRec({ authorId: viewer.id });
    expect(canEditContent(makePanel({ status: 'collecting' }), rec, viewer)).toBe(true);
    expect(canEditContent(makePanel({ status: 'in_progress' }), rec, viewer)).toBe(true);
    const started = { ...rec, status: 'playing' as const };
    expect(canEditContent(makePanel({ status: 'in_progress' }), started, viewer)).toBe(false);
    expect(contentLockReason(makePanel({ status: 'in_progress' }), started, viewer)).toMatch(/começou a jogar/);
    expect(canEditContent(makePanel({ status: 'finished' }), rec, viewer)).toBe(false);
  });

  it('outro participante não edita; dono edita até encerrar', () => {
    const rec = makeRec({ authorId: 'outra-pessoa' });
    expect(canEditContent(makePanel(), rec, me())).toBe(false);
    const owner = makePanel({ viewer: { role: 'owner' }, status: 'in_progress' });
    expect(canEditContent(owner, { ...rec, status: 'completed' }, me('owner'))).toBe(true);
    expect(canEditContent({ ...owner, status: 'finished' }, rec, me('owner'))).toBe(false);
  });

  it('progresso: só o dono, fora da fase de coleta', () => {
    expect(canEditProgress(makePanel({ viewer: { role: 'owner' }, status: 'collecting' }))).toBe(false);
    expect(canEditProgress(makePanel({ viewer: { role: 'owner' }, status: 'in_progress' }))).toBe(true);
    expect(canEditProgress(makePanel({ viewer: { role: 'participant' }, status: 'in_progress' }))).toBe(false);
  });
});
