import { Hono, type Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { validator } from 'hono/validator';
import { nanoid } from 'nanoid';
import { asc, eq } from 'drizzle-orm';
import { z, ZodError } from 'zod';
import {
  AppError,
  MAX_UPLOAD_BYTES,
  commentInput,
  createPanelInput,
  createRecommendationInput,
  deletePanelInput,
  gameSearchQuery,
  progressInput,
  reorderInput,
  updateMeInput,
  updatePanelInput,
  updateRecommendationInput,
} from '@12for12/shared';
import { platforms, user, type Database, type DbHandle } from '@12for12/db';
import { createAuth, type Auth } from './auth.ts';
import type { AppConfig } from './config.ts';
import { createComment, deleteComment, editComment, listComments } from './domain/comments.ts';
import { pgError, requireUser, requireVerified, type Actor, type DomainDeps } from './domain/context.ts';
import { igdbCoverUrl, steamCoverUrl } from './domain/covers.ts';
import {
  banMember,
  createPanel,
  deleteOwnedPanels,
  deletePanel,
  getPanel,
  listMembers,
  listMyPanels,
  openPanelByCode,
  rotateInviteCode,
  updatePanel,
} from './domain/panels.ts';
import {
  assertCanChangeCover,
  createRecommendation,
  removeRecommendation,
  reorderRecommendations,
  setUploadedCover,
  updateProgress,
  updateRecommendation,
} from './domain/recommendations.ts';
import { processCover } from './integrations/image.ts';
import { fallbackIndexHtml, injectMeta, panelOgMeta } from './og.ts';
import type {
  AlternativeCovers,
  CatalogGame,
  CoverOption,
  GameCatalog,
  ImageModerator,
  Logger,
  Mailer,
  ObjectStorage,
  SteamStore,
} from './ports.ts';

export type AppServices = {
  config: Pick<AppConfig, 'APP_URL' | 'RATE_LIMIT_ENABLED'>;
  /** Chave do Better Auth: do ambiente ou gerada e guardada no banco na primeira execução. */
  authSecret: (db: Database) => Promise<string>;
  /**
   * Há envio de e-mail configurado? Sem ele ninguém consegue confirmar a conta,
   * então a confirmação deixa de ser exigida: contas novas já nascem confirmadas
   * e as antigas valem como confirmadas.
   */
  emailEnabled: boolean;
  /** Conexão nova a cada requisição (serverless). */
  openDb: () => DbHandle;
  /** IGDB; null sem as chaves da Twitch (aí a busca usa a loja da Steam). */
  makeCatalog: (db: Database) => GameCatalog | null;
  /** Loja da Steam, sem chave. */
  steamStore: SteamStore;
  alternativeCovers: AlternativeCovers | null;
  storage: ObjectStorage;
  moderator: ImageModerator;
  mailer: Mailer;
  log: Logger;
  /** index.html publicado pelo projeto web, para a rota /p/:code. */
  loadIndexHtml: () => Promise<string>;
};

type Env = {
  Variables: {
    db: Database;
    deps: DomainDeps;
    auth: Auth;
    actor: Actor;
  };
};

const uuidParam = z.uuid();
const inviteCodeParam = z.string().regex(/^[A-Za-z0-9_-]{6,32}$/);
const coversQuery = z
  .object({
    igdbId: z.coerce.number().int().positive().optional(),
    steamAppId: z.coerce.number().int().positive().optional(),
    title: z.string().trim().min(1).max(120).optional(),
  })
  .refine(
    (q) => q.igdbId !== undefined || q.steamAppId !== undefined || q.title !== undefined,
    'Informe igdbId, steamAppId ou title',
  );

function idParam(c: Context, name: string): string {
  const parsed = uuidParam.safeParse(c.req.param(name));
  if (!parsed.success) throw new AppError('NOT_FOUND', 'Não encontrado');
  return parsed.data;
}

/** Validadores do Hono com Zod: tipam a entrada do cliente hc. */
const json = <S extends z.ZodType>(schema: S) => validator('json', (value) => schema.parse(value) as z.output<S>);
const query = <S extends z.ZodType>(schema: S) => validator('query', (value) => schema.parse(value) as z.output<S>);

const coverForm = validator('form', (value) => {
  const file = value['file'];
  if (!(file instanceof File)) throw new AppError('VALIDATION', 'Envie a imagem no campo "file"');
  if (file.size > MAX_UPLOAD_BYTES) throw new AppError('FILE_TOO_LARGE', 'A imagem passa de 4,5 MB');
  return { file };
});

export function createApp(s: AppServices) {
  const app = new Hono<Env>();
  const uploadUrl = (key: string) => s.storage.publicUrl(key);

  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json({ code: err.code, message: err.message }, err.status as 400);
    }
    if (err instanceof ZodError) {
      return c.json({ code: 'VALIDATION', message: err.issues[0]?.message ?? 'Dados inválidos' }, 400);
    }
    if (err instanceof HTTPException && err.status < 500) {
      return c.json({ code: 'VALIDATION', message: err.message }, err.status as 400);
    }
    s.log.error('Erro inesperado', { path: c.req.path, error: err });
    return c.json({ code: 'INTERNAL', message: 'Algo deu errado' }, 500);
  });

  // Banco, dependências e Better Auth por requisição.
  const withDb = async (c: Context<Env>, next: () => Promise<void>) => {
    const handle = s.openDb();
    const deps: DomainDeps = {
      db: handle.db,
      catalog: s.makeCatalog(handle.db),
      steam: s.steamStore,
      storage: s.storage,
      log: s.log,
    };
    c.set('db', handle.db);
    c.set('deps', deps);
    c.set(
      'auth',
      createAuth(handle.db, {
        config: s.config,
        secret: await s.authSecret(handle.db),
        emailEnabled: s.emailEnabled,
        mailer: s.mailer,
        log: s.log,
        onBeforeDeleteUser: (userId) => deleteOwnedPanels(deps, userId),
      }),
    );
    try {
      await next();
    } finally {
      await handle.close().catch((error) => s.log.warn('Falha ao fechar conexão', { error }));
    }
  };
  app.use('/api/*', withDb);
  app.use('/p/*', withDb);

  app.on(['GET', 'POST'], '/api/auth/*', (c) => c.var.auth.handler(c.req.raw));

  // Sessão -> actor (fora das rotas do próprio Better Auth).
  app.use('/api/*', async (c, next) => {
    if (c.req.path.startsWith('/api/auth/')) return next();
    const session = await c.var.auth.api.getSession({ headers: c.req.raw.headers });
    c.set(
      'actor',
      session ? { userId: session.user.id, emailVerified: session.user.emailVerified || !s.emailEnabled } : null,
    );
    await next();
  });

  const api = new Hono<Env>()
    // ---- Conta ----
    .get('/me', async (c) => {
      // Sem sessão: null em vez de 401, para o front não registrar erro a cada visita.
      if (!c.var.actor) return c.json(null);
      const me = c.var.actor;
      const [row] = await c.var.db
        .select({ id: user.id, email: user.email, handle: user.handle, emailVerified: user.emailVerified })
        .from(user)
        .where(eq(user.id, me.userId));
      if (!row) throw new AppError('UNAUTHENTICATED');
      return c.json({ ...row, emailVerified: me.emailVerified });
    })
    .patch('/me', json(updateMeInput), async (c) => {
      const me = requireUser(c.var.actor);
      const { handle } = c.req.valid('json');
      try {
        await c.var.db.update(user).set({ handle }).where(eq(user.id, me.userId));
      } catch (error) {
        if (pgError(error).code === '23505') throw new AppError('HANDLE_TAKEN', 'Esse @nome já está em uso');
        throw error;
      }
      return c.json({ handle });
    })

    // ---- Catálogo ----
    .get('/platforms', async (c) => {
      const rows = await c.var.db
        .select({ id: platforms.id, slug: platforms.slug, name: platforms.name, igdbPlatformId: platforms.igdbPlatformId })
        .from(platforms)
        .orderBy(asc(platforms.id));
      return c.json(rows);
    })
    .get('/games/search', query(gameSearchQuery), async (c) => {
      requireVerified(c.var.actor);
      const q = c.req.valid('query').q;
      // IGDB quando configurado (cobre console e já traz o ID da Steam); senão, a loja da Steam.
      const { catalog, steam } = c.var.deps;
      const results: CatalogGame[] = catalog ? await catalog.search(q) : await steam.search(q);
      c.header('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=3600');
      return c.json(results);
    })
    .get('/games/covers', query(coversQuery), async (c) => {
      requireVerified(c.var.actor);
      const q = c.req.valid('query');
      const options: CoverOption[] = [];
      let title = q.title ?? null;
      let steamAppId: number | null = null;
      if (q.igdbId !== undefined) {
        if (!c.var.deps.catalog) throw new AppError('UPSTREAM_UNAVAILABLE', 'Catálogo de jogos não configurado');
        const game = await c.var.deps.catalog.getById(q.igdbId);
        if (!game) throw new AppError('GAME_NOT_FOUND', 'Jogo não encontrado no catálogo');
        title = game.title;
        steamAppId = game.steamAppId;
        if (game.coverImageId) {
          options.push({ source: 'igdb', ref: game.coverImageId, url: igdbCoverUrl(game.coverImageId) });
        }
        if (game.steamAppId) {
          options.push({ source: 'steam', ref: String(game.steamAppId), url: steamCoverUrl(game.steamAppId) });
        }
      } else if (q.steamAppId !== undefined) {
        // Jogo da loja da Steam: a capa sai direto da CDN, sem consultar nada.
        steamAppId = q.steamAppId;
        options.push({ source: 'steam', ref: String(q.steamAppId), url: steamCoverUrl(q.steamAppId) });
      }
      if (s.alternativeCovers && title) options.push(...(await s.alternativeCovers.find({ title, steamAppId })));
      return c.json({ options });
    })

    // ---- Painéis ----
    .get('/panels', async (c) => c.json(await listMyPanels(c.var.deps, c.var.actor)))
    .post('/panels', json(createPanelInput), async (c) =>
      c.json(await createPanel(c.var.deps, c.var.actor, c.req.valid('json')), 201),
    )
    .get('/p/:code', async (c) => {
      const parsed = inviteCodeParam.safeParse(c.req.param('code'));
      if (!parsed.success) throw new AppError('LINK_EXPIRED', 'Link expirado ou inválido');
      return c.json(await openPanelByCode(c.var.deps, c.var.actor, parsed.data, uploadUrl));
    })
    .get('/panels/:id', async (c) => c.json(await getPanel(c.var.deps, c.var.actor, idParam(c, 'id'), uploadUrl)))
    .patch('/panels/:id', json(updatePanelInput), async (c) =>
      c.json(await updatePanel(c.var.deps, c.var.actor, idParam(c, 'id'), c.req.valid('json'))),
    )
    .delete('/panels/:id', json(deletePanelInput), async (c) => {
      await deletePanel(c.var.deps, c.var.actor, idParam(c, 'id'), c.req.valid('json').confirmTitle);
      return c.body(null, 204);
    })
    .post('/panels/:id/invite-code', async (c) =>
      c.json({ inviteCode: await rotateInviteCode(c.var.deps, c.var.actor, idParam(c, 'id')) }),
    )
    .put('/panels/:id/order', json(reorderInput), async (c) => {
      await reorderRecommendations(c.var.deps, c.var.actor, idParam(c, 'id'), c.req.valid('json').recommendationIds);
      return c.body(null, 204);
    })
    .get('/panels/:id/members', async (c) => c.json(await listMembers(c.var.deps, c.var.actor, idParam(c, 'id'))))
    .post('/panels/:id/bans/:userId', async (c) => {
      await banMember(c.var.deps, c.var.actor, idParam(c, 'id'), c.req.param('userId'));
      return c.body(null, 204);
    })

    // ---- Recomendações ----
    .post('/panels/:id/recommendations', json(createRecommendationInput), async (c) =>
      c.json(await createRecommendation(c.var.deps, c.var.actor, idParam(c, 'id'), c.req.valid('json')), 201),
    )
    .patch('/recommendations/:id', json(updateRecommendationInput), async (c) =>
      c.json(await updateRecommendation(c.var.deps, c.var.actor, idParam(c, 'id'), c.req.valid('json'))),
    )
    .put(
      '/recommendations/:id/cover',
      async (c, next) => {
        // Antes de ler o corpo e gastar CPU: permissão e tamanho declarado.
        await assertCanChangeCover(c.var.deps, c.var.actor, idParam(c, 'id'));
        const declared = Number(c.req.header('content-length') ?? 0);
        if (declared > MAX_UPLOAD_BYTES) throw new AppError('FILE_TOO_LARGE', 'A imagem passa de 4,5 MB');
        await next();
      },
      coverForm,
      async (c) => {
        const recId = idParam(c, 'id');
        const { file } = c.req.valid('form');
        const cover = await processCover(new Uint8Array(await file.arrayBuffer()));
        const verdict = await s.moderator.check(cover.data, cover.contentType);
        if (!verdict.allowed) throw new AppError('MODERATION_REJECTED', 'Essa imagem não passou na moderação');
        const key = `covers/${recId}/${nanoid(12)}.webp`;
        await s.storage.put(key, cover.data, cover.contentType);
        const rec = await setUploadedCover(c.var.deps, c.var.actor, recId, key);
        return c.json({ ...rec, coverUrl: uploadUrl(key) });
      },
    )
    .delete('/recommendations/:id', async (c) => {
      await removeRecommendation(c.var.deps, c.var.actor, idParam(c, 'id'));
      return c.body(null, 204);
    })
    .patch('/recommendations/:id/progress', json(progressInput), async (c) =>
      c.json(await updateProgress(c.var.deps, c.var.actor, idParam(c, 'id'), c.req.valid('json'))),
    )

    // ---- Conversa ----
    .get('/recommendations/:id/comments', async (c) =>
      c.json(await listComments(c.var.deps, c.var.actor, idParam(c, 'id'))),
    )
    .post('/recommendations/:id/comments', json(commentInput), async (c) =>
      c.json(await createComment(c.var.deps, c.var.actor, idParam(c, 'id'), c.req.valid('json').body), 201),
    )
    .patch('/comments/:id', json(commentInput), async (c) =>
      c.json(await editComment(c.var.deps, c.var.actor, idParam(c, 'id'), c.req.valid('json').body)),
    )
    .delete('/comments/:id', async (c) => {
      await deleteComment(c.var.deps, c.var.actor, idParam(c, 'id'));
      return c.body(null, 204);
    });

  const routes = app.route('/api', api);

  app.all('/api/*', (c) => c.json({ code: 'NOT_FOUND', message: 'Rota não encontrada' }, 404));

  // ---- Prévia do link (Open Graph) ----
  app.get('/p/:code', async (c) => {
    const parsed = inviteCodeParam.safeParse(c.req.param('code'));
    const [indexHtml, meta] = await Promise.all([
      s.loadIndexHtml().catch((error) => {
        s.log.warn('index.html indisponível, usando o mínimo', { error });
        return fallbackIndexHtml;
      }),
      parsed.success ? panelOgMeta(c.var.db, parsed.data, s.config.APP_URL, uploadUrl) : Promise.resolve(null),
    ]);
    c.header('X-Robots-Tag', 'noindex, nofollow');
    c.header('Cache-Control', 'public, s-maxage=60');
    return c.html(injectMeta(indexHtml, meta), meta ? 200 : 404);
  });

  return routes;
}

/** Tipo das rotas para o cliente hc do front. */
export type AppType = ReturnType<typeof createApp>;
