import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { comments, games, panels, recommendations, user, type Database } from '@12for12/db';
import {
  banMember,
  createPanel,
  deleteOwnedPanels,
  deletePanel,
  getPanel,
  listMyPanels,
  openPanelByCode,
  rotateInviteCode,
  updatePanel,
} from '../src/domain/panels.ts';
import {
  createRecommendation,
  removeRecommendation,
  reorderRecommendations,
  setUploadedCover,
  updateProgress,
  updateRecommendation,
} from '../src/domain/recommendations.ts';
import { createComment, deleteComment, editComment, listComments } from '../src/domain/comments.ts';
import type { DomainDeps } from '../src/domain/context.ts';
import {
  createTestDb,
  createUser,
  expectCode,
  makeDeps,
  type FakeCatalog,
  type FakeSteamStore,
  type FakeStorage,
} from './helpers.ts';

let db: Database;
let close: () => Promise<void>;
let deps: DomainDeps;
let catalog: FakeCatalog;
let steam: FakeSteamStore;
let storage: FakeStorage;
const uploadUrl = (key: string) => `https://cdn.test/${key}`;

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  ({ deps, catalog, steam, storage } = makeDeps(db));
});

afterAll(async () => {
  await close();
});

let igdbSeq = 1000;
const catalogGame = (title: string, extra: { steamAppId?: number } = {}) => {
  igdbSeq += 1;
  catalog.add({ igdbId: igdbSeq, title, ...extra });
  return { kind: 'catalog' as const, igdbId: igdbSeq };
};
const manualGame = (title: string) => ({ kind: 'manual' as const, title });
let steamSeq = 500_000;
const steamGame = (title: string, steamAppId = ++steamSeq) => {
  steam.add(steamAppId, title);
  return { kind: 'steam' as const, steamAppId };
};

async function setupPanel(title = 'Meu desafio') {
  const owner = await createUser(db);
  const panel = await createPanel(deps, owner, { title });
  const join = async () => {
    const friend = await createUser(db);
    await openPanelByCode(deps, friend, panel.inviteCode, uploadUrl);
    return friend;
  };
  return { owner, panel, join };
}

describe('painéis e entrada pelo link', () => {
  it('criar painel exige e-mail verificado', async () => {
    const unverified = await createUser(db, { verified: false });
    await expectCode(createPanel(deps, unverified, { title: 'X' }), 'EMAIL_NOT_VERIFIED');
    await expectCode(createPanel(deps, null, { title: 'X' }), 'UNAUTHENTICATED');
  });

  it('o link transforma quem está verificado em participante', async () => {
    const { panel, join } = await setupPanel();
    const friend = await join();
    const view = await getPanel(deps, friend, panel.id, uploadUrl);
    expect(view.viewer.role).toBe('participant');
    expect(view.inviteCode).toBeNull();

    const mine = await listMyPanels(deps, friend);
    expect(mine.map((p) => [p.id, p.role])).toEqual([[panel.id, 'participant']]);
  });

  it('visitante vê o painel pelo link, sem conversa e sem código', async () => {
    const { panel } = await setupPanel();
    const unverified = await createUser(db, { verified: false });
    for (const actor of [null, unverified]) {
      const view = await openPanelByCode(deps, actor, panel.inviteCode, uploadUrl);
      expect(view.viewer.role).toBe('visitor');
      expect(view.inviteCode).toBeNull();
    }
    await expectCode(getPanel(deps, unverified, panel.id, uploadUrl), 'NOT_FOUND');
  });

  it('rotacionar o link invalida o antigo, e quem já participa continua', async () => {
    const { owner, panel, join } = await setupPanel();
    const friend = await join();
    const newCode = await rotateInviteCode(deps, owner, panel.id);
    expect(newCode).not.toBe(panel.inviteCode);
    await expectCode(openPanelByCode(deps, friend, panel.inviteCode, uploadUrl), 'LINK_EXPIRED');
    const view = await getPanel(deps, friend, panel.id, uploadUrl);
    expect(view.viewer.role).toBe('participant');
  });

  it('as datas de fase guardam só a primeira entrada', async () => {
    const { owner, panel } = await setupPanel();
    const started = await updatePanel(deps, owner, panel.id, { status: 'in_progress' });
    expect(started.startedAt).toBeInstanceOf(Date);
    await updatePanel(deps, owner, panel.id, { status: 'collecting' });
    const again = await updatePanel(deps, owner, panel.id, { status: 'in_progress' });
    expect(again.startedAt?.getTime()).toBe(started.startedAt?.getTime());
  });

  it('só o dono muda a fase', async () => {
    const { panel, join } = await setupPanel();
    const friend = await join();
    await expectCode(updatePanel(deps, friend, panel.id, { status: 'finished' }), 'FORBIDDEN');
  });
});

describe('criar recomendação', () => {
  it('um jogo por pessoa e nada para o dono', async () => {
    const { owner, panel, join } = await setupPanel();
    const friend = await join();
    await createRecommendation(deps, friend, panel.id, { game: catalogGame('Hades') });
    await expectCode(
      createRecommendation(deps, friend, panel.id, { game: catalogGame('Celeste') }),
      'ALREADY_RECOMMENDED',
    );
    await expectCode(
      createRecommendation(deps, owner, panel.id, { game: catalogGame('Celeste') }),
      'OWNER_CANNOT_RECOMMEND',
    );
  });

  it('quem não entrou pelo link não recomenda', async () => {
    const { panel } = await setupPanel();
    const stranger = await createUser(db);
    await expectCode(createRecommendation(deps, stranger, panel.id, { game: manualGame('X') }), 'FORBIDDEN');
  });

  it('o painel aceita no máximo 12 jogos, inclusive com pedidos simultâneos', async () => {
    const { panel, join } = await setupPanel();
    for (let i = 0; i < 11; i++) {
      const friend = await join();
      await createRecommendation(deps, friend, panel.id, { game: manualGame(`Jogo ${i}`) });
    }
    const [a, b] = [await join(), await join()];
    const results = await Promise.allSettled([
      createRecommendation(deps, a, panel.id, { game: manualGame('Último A') }),
      createRecommendation(deps, b, panel.id, { game: manualGame('Último B') }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason.code).toBe('PANEL_FULL');

    const count = await db.select().from(recommendations).where(eq(recommendations.panelId, panel.id));
    expect(count).toHaveLength(12);
  });

  it('o mesmo jogo do catálogo não entra duas vezes', async () => {
    const { panel, join } = await setupPanel();
    const hk = catalogGame('Hollow Knight');
    await createRecommendation(deps, await join(), panel.id, { game: hk });
    await expectCode(createRecommendation(deps, await join(), panel.id, { game: hk }), 'DUPLICATE_GAME');
  });

  it('jogos diferentes com o mesmo nome no catálogo convivem', async () => {
    const { panel, join } = await setupPanel();
    await createRecommendation(deps, await join(), panel.id, { game: catalogGame('God of War') });
    await createRecommendation(deps, await join(), panel.id, { game: catalogGame('God of War') });
  });

  it('manual colide com catálogo pelo título, nos dois sentidos', async () => {
    const one = await setupPanel();
    await createRecommendation(deps, await one.join(), one.panel.id, { game: manualGame('hollow knight!') });
    await expectCode(
      createRecommendation(deps, await one.join(), one.panel.id, { game: catalogGame('Hollow Knight') }),
      'DUPLICATE_GAME',
    );

    const two = await setupPanel();
    await createRecommendation(deps, await two.join(), two.panel.id, { game: catalogGame('The Witcher 3') });
    await expectCode(
      createRecommendation(deps, await two.join(), two.panel.id, { game: manualGame('Witcher 3') }),
      'DUPLICATE_GAME',
    );
  });

  it('o mesmo jogo pode estar em painéis diferentes', async () => {
    const hades = catalogGame('Hades II');
    const a = await setupPanel();
    const b = await setupPanel();
    await createRecommendation(deps, await a.join(), a.panel.id, { game: hades });
    await createRecommendation(deps, await b.join(), b.panel.id, { game: hades });
  });

  it('capa padrão vem do IGDB; capa externa precisa ser do jogo', async () => {
    const { panel, join } = await setupPanel();
    const friend = await join();
    const ref = catalogGame('Outer Wilds', { steamAppId: 753640 });
    await expectCode(
      createRecommendation(deps, friend, panel.id, { game: ref, cover: { source: 'steam', ref: '1' } }),
      'INVALID_COVER',
    );
    await expectCode(
      createRecommendation(deps, friend, panel.id, {
        game: ref,
        cover: { source: 'steamgriddb', ref: 'https://evil.example.com/x.png' },
      }),
      'INVALID_COVER',
    );
    const rec = await createRecommendation(deps, friend, panel.id, { game: ref });
    expect(rec.coverSource).toBe('igdb');
    const steam = await updateRecommendation(deps, friend, rec.id, { cover: { source: 'steam', ref: '753640' } });
    expect(steam.coverSource).toBe('steam');
  });

  it('painel encerrado não recebe recomendações', async () => {
    const { owner, panel, join } = await setupPanel();
    const friend = await join();
    await updatePanel(deps, owner, panel.id, { status: 'finished' });
    await expectCode(createRecommendation(deps, friend, panel.id, { game: manualGame('X') }), 'PHASE_LOCKED');
  });
});

describe('jogos da loja da Steam', () => {
  it('entram com a capa vertical da Steam e são uma linha só entre painéis', async () => {
    const ref = steamGame('Hollow Knight: Silksong');
    const a = await setupPanel();
    const b = await setupPanel();
    const recA = await createRecommendation(deps, await a.join(), a.panel.id, { game: ref });
    const recB = await createRecommendation(deps, await b.join(), b.panel.id, { game: ref });
    expect(recA.gameId).toBe(recB.gameId);
    expect(recA.coverSource).toBe('steam');
    expect(recA.coverRef).toBe(String(ref.steamAppId));
    const [row] = await db.select().from(games).where(eq(games.id, recA.gameId));
    expect(row).toMatchObject({ source: 'steam', igdbId: null, steamAppId: ref.steamAppId, title: 'Hollow Knight: Silksong' });
  });

  it('o mesmo jogo da Steam não entra duas vezes no painel', async () => {
    const { panel, join } = await setupPanel();
    const ref = steamGame('Balatro');
    await createRecommendation(deps, await join(), panel.id, { game: ref });
    await expectCode(createRecommendation(deps, await join(), panel.id, { game: ref }), 'DUPLICATE_GAME');
  });

  it('Steam e IGDB colidem pelo ID da Steam, nos dois sentidos', async () => {
    const one = await setupPanel();
    await createRecommendation(deps, await one.join(), one.panel.id, { game: steamGame('Hades', 1145360) });
    await expectCode(
      createRecommendation(deps, await one.join(), one.panel.id, { game: catalogGame('Hades: Edição IGDB', { steamAppId: 1145360 }) }),
      'DUPLICATE_GAME',
    );

    const two = await setupPanel();
    await createRecommendation(deps, await two.join(), two.panel.id, { game: catalogGame('Celeste', { steamAppId: 504230 }) });
    await expectCode(
      createRecommendation(deps, await two.join(), two.panel.id, { game: steamGame('Celeste (Steam)', 504230) }),
      'DUPLICATE_GAME',
    );
  });

  it('IGDB sem ID da Steam colide pelo título; com ID diferente, convive', async () => {
    const one = await setupPanel();
    await createRecommendation(deps, await one.join(), one.panel.id, { game: catalogGame('Tunic') });
    await expectCode(createRecommendation(deps, await one.join(), one.panel.id, { game: steamGame('TUNIC') }), 'DUPLICATE_GAME');

    const two = await setupPanel();
    await createRecommendation(deps, await two.join(), two.panel.id, { game: catalogGame('Resident Evil 4', { steamAppId: 254700 }) });
    await createRecommendation(deps, await two.join(), two.panel.id, { game: steamGame('Resident Evil 4', 2050650) });
  });

  it('Steam e manual colidem pelo título', async () => {
    const { panel, join } = await setupPanel();
    await createRecommendation(deps, await join(), panel.id, { game: steamGame('Dave the Diver') });
    await expectCode(createRecommendation(deps, await join(), panel.id, { game: manualGame('dave the diver') }), 'DUPLICATE_GAME');
  });

  it('só aceita o que a Steam confirma como jogo', async () => {
    const { panel, join } = await setupPanel();
    const friend = await join();
    const soundtrack = steamGame('Silksong - Official Soundtrack');
    steam.notGames.add(soundtrack.steamAppId);
    await expectCode(createRecommendation(deps, friend, panel.id, { game: soundtrack }), 'GAME_NOT_FOUND');
    await expectCode(createRecommendation(deps, friend, panel.id, { game: { kind: 'steam', steamAppId: 1 } }), 'GAME_NOT_FOUND');
  });

  it('a capa externa precisa ser da Steam do próprio jogo', async () => {
    const { panel, join } = await setupPanel();
    const friend = await join();
    const ref = steamGame('Hollow Knight', 367520);
    await expectCode(
      createRecommendation(deps, friend, panel.id, { game: ref, cover: { source: 'igdb', ref: 'co1rgi' } }),
      'INVALID_COVER',
    );
    await expectCode(
      createRecommendation(deps, friend, panel.id, { game: ref, cover: { source: 'steam', ref: '1' } }),
      'INVALID_COVER',
    );
  });

  it('sem IGDB configurado, um jogo do IGDB é recusado com aviso claro', async () => {
    const { panel, join } = await setupPanel();
    const noIgdb: DomainDeps = { ...deps, catalog: null };
    await expectCode(createRecommendation(noIgdb, await join(), panel.id, { game: catalogGame('Outer Wilds') }), 'UPSTREAM_UNAVAILABLE');
  });

  it('trocar um jogo da Steam por outro mantém a linha compartilhada', async () => {
    const { panel, join } = await setupPanel();
    const friend = await join();
    const rec = await createRecommendation(deps, friend, panel.id, { game: steamGame('Cuphead') });
    await updateRecommendation(deps, friend, rec.id, { game: manualGame('Um jogo de game jam') });
    const [still] = await db.select({ id: games.id }).from(games).where(eq(games.id, rec.gameId));
    expect(still?.id).toBe(rec.gameId);
  });
});

describe('trocar e remover recomendação', () => {
  async function withRecommendation() {
    const ctx = await setupPanel();
    const author = await ctx.join();
    const rec = await createRecommendation(deps, author, ctx.panel.id, { game: manualGame('Okami') });
    return { ...ctx, author, rec };
  }

  it('o autor troca enquanto coleta; o jogo manual antigo some', async () => {
    const { author, rec } = await withRecommendation();
    const updated = await updateRecommendation(deps, author, rec.id, { game: catalogGame('Ōkami HD') });
    expect(updated.ownerEditedAt).toBeNull();
    const old = await db.select().from(games).where(eq(games.id, rec.gameId));
    expect(old).toHaveLength(0);
  });

  it('outro participante não mexe na recomendação alheia', async () => {
    const { rec, join } = await withRecommendation();
    const other = await join();
    await expectCode(removeRecommendation(deps, other, rec.id), 'FORBIDDEN');
  });

  it('em andamento, o autor perde a edição quando o dono começa a jogar', async () => {
    const { owner, panel, author, rec } = await withRecommendation();
    await updatePanel(deps, owner, panel.id, { status: 'in_progress' });
    await updateRecommendation(deps, author, rec.id, { game: manualGame('Okami HD') });
    await updateProgress(deps, owner, rec.id, { status: 'playing' });
    await expectCode(updateRecommendation(deps, author, rec.id, { game: manualGame('Okamiden') }), 'PHASE_LOCKED');
    await expectCode(removeRecommendation(deps, author, rec.id), 'PHASE_LOCKED');
  });

  it('o dono edita com selo e não edita com o painel encerrado', async () => {
    const { owner, panel, rec } = await withRecommendation();
    const edited = await updateRecommendation(deps, owner, rec.id, { game: manualGame('Okami (2006)') });
    expect(edited.ownerEditedAt).toBeInstanceOf(Date);
    await updatePanel(deps, owner, panel.id, { status: 'finished' });
    await expectCode(removeRecommendation(deps, owner, rec.id), 'PHASE_LOCKED');
  });

  it('remover libera a vaga e apaga a capa enviada', async () => {
    const { author, panel, rec } = await withRecommendation();
    await storage.put('covers/a.webp', new Uint8Array([1]), 'image/webp');
    await setUploadedCover(deps, author, rec.id, 'covers/a.webp');
    await removeRecommendation(deps, author, rec.id);
    expect(storage.deleted).toContain('covers/a.webp');
    await createRecommendation(deps, author, panel.id, { game: manualGame('Outro jogo') });
  });

  it('trocar a capa enviada apaga a anterior; sem permissão, apaga a nova', async () => {
    const { author, rec, join } = await withRecommendation();
    await setUploadedCover(deps, author, rec.id, 'covers/1.webp');
    await setUploadedCover(deps, author, rec.id, 'covers/2.webp');
    expect(storage.deleted).toContain('covers/1.webp');
    const other = await join();
    await expectCode(setUploadedCover(deps, other, rec.id, 'covers/3.webp'), 'FORBIDDEN');
    expect(storage.deleted).toContain('covers/3.webp');
  });
});

describe('progresso do dono', () => {
  async function inProgress() {
    const ctx = await setupPanel();
    const rec = await createRecommendation(deps, await ctx.join(), ctx.panel.id, { game: manualGame('Celeste') });
    return { ...ctx, rec };
  }

  it('só com o desafio começado', async () => {
    const { owner, rec } = await inProgress();
    await expectCode(updateProgress(deps, owner, rec.id, { status: 'playing' }), 'PHASE_LOCKED');
  });

  it('datas, nota e volta para não iniciado', async () => {
    const { owner, panel, rec } = await inProgress();
    await updatePanel(deps, owner, panel.id, { status: 'in_progress' });
    await expectCode(updateProgress(deps, owner, rec.id, { rating: 8 }), 'VALIDATION');

    const playing = await updateProgress(deps, owner, rec.id, { status: 'playing', minutesPlayed: 90, platformId: 1 });
    expect(playing.startedAt).toBeInstanceOf(Date);
    expect(playing.finishedAt).toBeNull();

    const done = await updateProgress(deps, owner, rec.id, { status: 'completed', rating: 9, review: 'Lindo' });
    expect(done.finishedAt).toBeInstanceOf(Date);
    expect(done.rating).toBe(9);

    const reset = await updateProgress(deps, owner, rec.id, { status: 'not_started' });
    expect([reset.startedAt, reset.finishedAt, reset.rating, reset.review]).toEqual([null, null, null, null]);
    expect(reset.minutesPlayed).toBe(90);
  });

  it('participante não registra progresso; plataforma precisa existir', async () => {
    const { owner, panel, rec, join } = await inProgress();
    await updatePanel(deps, owner, panel.id, { status: 'in_progress' });
    await expectCode(updateProgress(deps, await join(), rec.id, { status: 'playing' }), 'FORBIDDEN');
    await expectCode(updateProgress(deps, owner, rec.id, { platformId: 999 }), 'VALIDATION');
  });

  it('com o painel encerrado o dono ainda avalia', async () => {
    const { owner, panel, rec } = await inProgress();
    await updatePanel(deps, owner, panel.id, { status: 'finished' });
    const row = await updateProgress(deps, owner, rec.id, { status: 'dropped', rating: 3 });
    expect(row.rating).toBe(3);
  });
});

describe('reordenação', () => {
  it('o dono reordena com a lista completa', async () => {
    const { owner, panel, join } = await setupPanel();
    const ids: string[] = [];
    for (const title of ['A', 'B', 'C']) {
      ids.push((await createRecommendation(deps, await join(), panel.id, { game: manualGame(title) })).id);
    }
    await reorderRecommendations(deps, owner, panel.id, [ids[2]!, ids[0]!, ids[1]!]);
    const view = await getPanel(deps, owner, panel.id, uploadUrl);
    expect(view.recommendations.map((r) => r.game.title)).toEqual(['C', 'A', 'B']);

    await expectCode(reorderRecommendations(deps, owner, panel.id, [ids[0]!, ids[1]!]), 'ORDER_MISMATCH');
    await expectCode(
      reorderRecommendations(deps, owner, panel.id, [ids[0]!, ids[0]!, ids[1]!]),
      'ORDER_MISMATCH',
    );
    await expectCode(reorderRecommendations(deps, await join(), panel.id, ids), 'FORBIDDEN');
  });
});

describe('conversa', () => {
  it('participantes conversam; visitante não vê; dono apaga, outro participante não', async () => {
    const { owner, panel, join } = await setupPanel();
    const author = await join();
    const other = await join();
    const rec = await createRecommendation(deps, author, panel.id, { game: manualGame('Disco Elysium') });

    const comment = await createComment(deps, other, rec.id, 'Esse é ótimo');
    await createComment(deps, owner, rec.id, 'Vou começar hoje');
    await expectCode(listComments(deps, null, rec.id), 'FORBIDDEN');
    expect((await listComments(deps, author, rec.id)).map((c) => c.body)).toEqual(['Esse é ótimo', 'Vou começar hoje']);

    await expectCode(editComment(deps, author, comment.id, 'hackeado'), 'FORBIDDEN');
    const edited = await editComment(deps, other, comment.id, 'Esse é ótimo demais');
    expect(edited.editedAt).toBeInstanceOf(Date);

    await expectCode(deleteComment(deps, author, comment.id), 'FORBIDDEN');
    await deleteComment(deps, owner, comment.id);

    const view = await getPanel(deps, author, panel.id, uploadUrl);
    expect(view.recommendations[0]!.commentCount).toBe(1);
    const publicView = await openPanelByCode(deps, null, panel.inviteCode, uploadUrl);
    expect(publicView.recommendations[0]!.commentCount).toBeNull();
  });
});

describe('banimento', () => {
  it('tira a recomendação e os comentários e impede a volta pelo link', async () => {
    const { owner, panel, join } = await setupPanel();
    const troll = await join();
    const friend = await join();
    const trollRec = await createRecommendation(deps, troll, panel.id, { game: manualGame('Spam') });
    const friendRec = await createRecommendation(deps, friend, panel.id, { game: manualGame('Bom jogo') });
    await createComment(deps, troll, friendRec.id, 'lixo');
    await createComment(deps, friend, friendRec.id, 'valeu');

    await expectCode(banMember(deps, friend, panel.id, troll.userId), 'FORBIDDEN');
    await banMember(deps, owner, panel.id, troll.userId);

    const remaining = await db.select().from(recommendations).where(eq(recommendations.panelId, panel.id));
    expect(remaining.map((r) => r.id)).toEqual([friendRec.id]);
    const left = await db.select().from(comments).where(eq(comments.recommendationId, friendRec.id));
    expect(left.map((c) => c.body)).toEqual(['valeu']);
    expect(await db.select().from(games).where(eq(games.id, trollRec.gameId))).toHaveLength(0);

    const view = await openPanelByCode(deps, troll, panel.inviteCode, uploadUrl);
    expect(view.viewer.role).toBe('visitor');
    await expectCode(createRecommendation(deps, troll, panel.id, { game: manualGame('Volta') }), 'FORBIDDEN');
  });
});

describe('apagar painel e conta', () => {
  it('apagar painel exige o título e leva capas e jogos manuais', async () => {
    const { owner, panel, join } = await setupPanel('Desafio 2027');
    const friend = await join();
    const rec = await createRecommendation(deps, friend, panel.id, { game: manualGame('Tunic') });
    await setUploadedCover(deps, friend, rec.id, 'covers/tunic.webp');

    await expectCode(deletePanel(deps, owner, panel.id, 'desafio 2027'), 'TITLE_MISMATCH');
    await deletePanel(deps, owner, panel.id, 'Desafio 2027');
    expect(await db.select().from(panels).where(eq(panels.id, panel.id))).toHaveLength(0);
    expect(await db.select().from(games).where(eq(games.id, rec.gameId))).toHaveLength(0);
    expect(storage.deleted).toContain('covers/tunic.webp');
  });

  it('excluir a conta apaga os painéis dela e anonimiza o resto', async () => {
    const leaving = await createUser(db);
    const ownPanel = await createPanel(deps, leaving, { title: 'Painel de quem sai' });

    const { panel: friendsPanel, owner: friendOwner } = await setupPanel();
    await openPanelByCode(deps, leaving, friendsPanel.inviteCode, uploadUrl);
    const rec = await createRecommendation(deps, leaving, friendsPanel.id, { game: manualGame('Inside') });
    await createComment(deps, leaving, rec.id, 'Joga no escuro');

    await deleteOwnedPanels(deps, leaving.userId);
    await db.delete(user).where(eq(user.id, leaving.userId)); // o que o Better Auth faz depois do hook

    expect(await db.select().from(panels).where(eq(panels.id, ownPanel.id))).toHaveLength(0);
    const view = await getPanel(deps, friendOwner, friendsPanel.id, uploadUrl);
    expect(view.recommendations[0]!.author).toBeNull();
    expect(view.recommendations[0]!.game.title).toBe('Inside');
    const thread = await listComments(deps, friendOwner, rec.id);
    expect(thread[0]!.author).toBeNull();
  });
});
