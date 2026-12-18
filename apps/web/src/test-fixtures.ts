import type { Me, PanelData, Rec } from './lib/queries.ts';

let seq = 0;

export function makeRec(over: Partial<Rec> & { authorId?: string | null } = {}): Rec {
  seq += 1;
  const { authorId, ...rest } = over;
  return {
    id: `rec-${seq}`,
    position: seq,
    author: authorId === null ? null : { id: authorId ?? `user-${seq}`, handle: `amigo${seq}` },
    game: { id: `game-${seq}`, source: 'igdb', title: `Jogo ${seq}`, igdbId: seq, steamAppId: null, releaseYear: 2020 },
    cover: null,
    status: 'not_started',
    startedAt: null,
    finishedAt: null,
    rating: null,
    review: null,
    minutesPlayed: null,
    platform: null,
    ownerEdited: false,
    commentCount: 0,
    ...rest,
  };
}

export function makePanel(over: Partial<PanelData> = {}): PanelData {
  const recommendations = over.recommendations ?? [];
  return {
    id: 'panel-1',
    title: 'Desafio 2027',
    status: 'collecting',
    startedAt: null,
    finishedAt: null,
    createdAt: '2026-12-18T12:00:00.000Z',
    owner: { id: 'owner', handle: 'dono' },
    inviteCode: null,
    viewer: { role: 'participant' },
    slotsLeft: 12 - recommendations.length,
    ...over,
    recommendations,
  };
}

export const me = (id = 'me'): Me => ({ id, email: `${id}@test.dev`, handle: id, emailVerified: true });
