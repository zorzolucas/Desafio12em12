import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { eq } from 'drizzle-orm';
import { appSecrets, panels, rateLimit, recommendations, user, type Database } from '@12for12/db';
import { createApp } from '../src/app.ts';
import { loadOrCreateSecret } from '../src/secrets.ts';
import type { MailMessage, Mailer } from '../src/ports.ts';
import { createTestDb, FakeCatalog, FakeModerator, FakeSteamStore, FakeStorage, silentLogger } from './helpers.ts';

const APP_URL = 'http://localhost:5173';

class FakeMailer implements Mailer {
  readonly sent: MailMessage[] = [];
  async send(message: MailMessage) {
    this.sent.push(message);
  }
  lastLinkTo(email: string) {
    const msg = [...this.sent].reverse().find((m) => m.to === email);
    const url = msg?.text.match(/https?:\/\/\S+/)?.[0];
    if (!url) throw new Error(`Nenhum link enviado para ${email}`);
    return url;
  }
}

let db: Database;
let close: () => Promise<void>;
let app: ReturnType<typeof createApp>;
const mailer = new FakeMailer();
const storage = new FakeStorage();
const moderator = new FakeModerator();
const catalog = new FakeCatalog();
const steamStore = new FakeSteamStore();

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  app = createApp({
    config: { APP_URL, RATE_LIMIT_ENABLED: false },
    authSecret: async () => 'test-secret-test-secret-test-secret-00',
    emailEnabled: true,
    openDb: () => ({ db, close: async () => {} }),
    makeCatalog: () => catalog,
    steamStore,
    alternativeCovers: null,
    storage,
    moderator,
    mailer,
    log: silentLogger,
    loadIndexHtml: async () => '<!doctype html><html><head><title>12 for 12</title></head><body></body></html>',
  });
});

afterAll(async () => {
  await close();
});

/** Cliente mínimo que guarda o cookie de sessão, como um navegador. */
function client(target: () => ReturnType<typeof createApp> = () => app) {
  let cookie = '';
  const call = async (method: string, path: string, body?: unknown, extra: RequestInit = {}) => {
    const headers = new Headers(extra.headers);
    headers.set('Origin', APP_URL);
    if (cookie) headers.set('Cookie', cookie);
    let payload = extra.body;
    if (body !== undefined) {
      headers.set('Content-Type', 'application/json');
      payload = JSON.stringify(body);
    }
    const res = await target().request(path, { method, headers, body: payload });
    const setCookies = res.headers.getSetCookie();
    if (setCookies.length > 0) {
      const jar = new Map(cookie ? cookie.split('; ').map((p) => p.split('=') as [string, string]) : []);
      for (const sc of setCookies) {
        const [pair] = sc.split(';');
        const [name, ...value] = pair!.split('=');
        jar.set(name!, value.join('='));
      }
      cookie = [...jar].filter(([, v]) => v !== '').map(([k, v]) => `${k}=${v}`).join('; ');
    }
    return res;
  };
  return { call };
}

let seq = 0;
async function signUp(opts: { verify?: boolean } = {}) {
  seq += 1;
  const email = `pessoa${seq}@test.dev`;
  const handle = `pessoa_${seq}`;
  const c = client();
  const res = await c.call('POST', '/api/auth/sign-up/email', { email, password: 'senha-forte-123', name: handle, handle });
  expect(res.status).toBe(200);
  if (opts.verify !== false) {
    const link = new URL(mailer.lastLinkTo(email));
    const verify = await c.call('GET', link.pathname + link.search);
    expect([200, 302]).toContain(verify.status);
  }
  return { ...c, email, handle };
}

async function png(width = 300, height = 450) {
  return sharp({ create: { width, height, channels: 3, background: { r: 200, g: 40, b: 90 } } })
    .png()
    .withMetadata({ exif: { IFD0: { Copyright: 'segredo' } } })
    .toBuffer();
}

describe('API', () => {
  it('cadastro valida o @nome e não aceita repetido', async () => {
    const c = client();
    const bad = await c.call('POST', '/api/auth/sign-up/email', {
      email: 'ruim@test.dev',
      password: 'senha-forte-123',
      name: 'x',
      handle: 'Nome Inválido!',
    });
    expect(bad.status).toBe(400);

    const first = await signUp();
    const dup = await client().call('POST', '/api/auth/sign-up/email', {
      email: 'outro@test.dev',
      password: 'senha-forte-123',
      name: 'x',
      handle: first.handle,
    });
    expect(dup.status).toBe(400);
    expect(await dup.text()).toContain('HANDLE_TAKEN');
  });

  it('sem e-mail verificado não cria painel', async () => {
    const u = await signUp({ verify: false });
    const me = await (await u.call('GET', '/api/me')).json();
    expect(me.emailVerified).toBe(false);
    const res = await u.call('POST', '/api/panels', { title: 'X' });
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('sem IGDB, a busca e as capas vêm da loja da Steam', async () => {
    steamStore.add(1030300, 'Hollow Knight: Silksong', 2025);
    const steamOnly = createApp({
      config: { APP_URL, RATE_LIMIT_ENABLED: false },
      authSecret: async () => 'test-secret-test-secret-test-secret-00',
      emailEnabled: true,
      openDb: () => ({ db, close: async () => {} }),
      makeCatalog: () => null,
      steamStore,
      alternativeCovers: null,
      storage,
      moderator,
      mailer,
      log: silentLogger,
      loadIndexHtml: async () => '<!doctype html><html><head></head><body></body></html>',
    });
    const owner = await signUp();
    const friend = await signUp();
    const asOwner = client(() => steamOnly);
    const asFriend = client(() => steamOnly);
    for (const [c, u] of [[asOwner, owner], [asFriend, friend]] as const) {
      expect((await c.call('POST', '/api/auth/sign-in/email', { email: u.email, password: 'senha-forte-123' })).status).toBe(200);
    }

    const search = await asFriend.call('GET', '/api/games/search?q=silksong');
    expect(search.status).toBe(200);
    expect(await search.json()).toEqual([
      expect.objectContaining({ source: 'steam', igdbId: null, steamAppId: 1030300, title: 'Hollow Knight: Silksong' }),
    ]);

    const covers = await (await asFriend.call('GET', '/api/games/covers?steamAppId=1030300&title=Silksong')).json();
    expect(covers.options).toEqual([
      {
        source: 'steam',
        ref: '1030300',
        url: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1030300/library_600x900_2x.jpg',
      },
    ]);
    expect((await asFriend.call('GET', '/api/games/covers?igdbId=1')).status).toBe(502);

    const panel = await (await asOwner.call('POST', '/api/panels', { title: 'Só Steam' })).json();
    await asFriend.call('GET', `/api/p/${panel.inviteCode}`);
    const rec = await asFriend.call('POST', `/api/panels/${panel.id}/recommendations`, {
      game: { kind: 'steam', steamAppId: 1030300 },
    });
    expect(rec.status).toBe(201);
    const view = await (await asOwner.call('GET', `/api/panels/${panel.id}`)).json();
    expect(view.recommendations[0].game).toMatchObject({ source: 'steam', steamAppId: 1030300, releaseYear: 2025 });
    expect(view.recommendations[0].cover.url).toContain('/1030300/library_600x900_2x.jpg');
  });

  it('sem envio de e-mail, a conta já nasce confirmada e as antigas valem como confirmadas', async () => {
    const pending = await signUp({ verify: false });
    const sentBefore = mailer.sent.length;
    const noEmail = createApp({
      config: { APP_URL, RATE_LIMIT_ENABLED: false },
      authSecret: async () => 'test-secret-test-secret-test-secret-00',
      emailEnabled: false,
      openDb: () => ({ db, close: async () => {} }),
      makeCatalog: () => catalog,
      steamStore,
      alternativeCovers: null,
      storage,
      moderator,
      mailer,
      log: silentLogger,
      loadIndexHtml: async () => '<!doctype html><html><head></head><body></body></html>',
    });

    const fresh = client(() => noEmail);
    const res = await fresh.call('POST', '/api/auth/sign-up/email', {
      email: 'sem-email@test.dev',
      password: 'senha-forte-123',
      name: 'sem_email',
      handle: 'sem_email',
    });
    expect(res.status).toBe(200);
    expect(mailer.sent.length).toBe(sentBefore);
    // Gravado como confirmado, para continuar valendo quando o e-mail for configurado.
    const [stored] = await db.select({ v: user.emailVerified }).from(user).where(eq(user.email, 'sem-email@test.dev'));
    expect(stored?.v).toBe(true);
    expect((await (await fresh.call('GET', '/api/me')).json()).emailVerified).toBe(true);
    expect((await fresh.call('POST', '/api/panels', { title: 'Sem e-mail' })).status).toBe(201);

    // A mesma sessão de quem se cadastrou antes, agora num servidor sem e-mail.
    const before = client(() => noEmail);
    const signIn = await before.call('POST', '/api/auth/sign-in/email', { email: pending.email, password: 'senha-forte-123' });
    expect(signIn.status).toBe(200);
    expect((await (await before.call('GET', '/api/me')).json()).emailVerified).toBe(true);
    expect((await before.call('POST', '/api/panels', { title: 'Antes do e-mail' })).status).toBe(201);
  });

  it('fluxo completo: painel, link, recomendação, capa, conversa e prévia', async () => {
    const owner = await signUp();
    const friend = await signUp();

    const created = await owner.call('POST', '/api/panels', { title: '12 for 12 de 2027' });
    expect(created.status).toBe(201);
    const panel = await created.json();

    const ownerView = await (await owner.call('GET', `/api/panels/${panel.id}`)).json();
    expect(ownerView.inviteCode).toBe(panel.inviteCode);

    const joined = await (await friend.call('GET', `/api/p/${panel.inviteCode}`)).json();
    expect(joined.viewer.role).toBe('participant');

    const recRes = await friend.call('POST', `/api/panels/${panel.id}/recommendations`, {
      game: { kind: 'manual', title: 'Cave Story' },
    });
    expect(recRes.status).toBe(201);
    const rec = await recRes.json();

    // Upload: sai 600x900 em WebP, sem EXIF.
    const form = new FormData();
    form.set('file', new File([await png()], 'capa.png', { type: 'image/png' }));
    const up = await friend.call('PUT', `/api/recommendations/${rec.id}/cover`, undefined, { body: form });
    expect(up.status).toBe(200);
    const { coverRef } = await up.json();
    const stored = storage.objects.get(coverRef)!;
    const meta = await sharp(stored.body).metadata();
    expect([meta.format, meta.width, meta.height, meta.exif]).toEqual(['webp', 600, 900, undefined]);

    // Moderação bloqueia ou cai: nada é gravado.
    const before = storage.objects.size;
    for (const [verdict, status, code] of [
      ['block', 422, 'MODERATION_REJECTED'],
      ['down', 503, 'MODERATION_UNAVAILABLE'],
    ] as const) {
      moderator.verdict = verdict;
      const f = new FormData();
      f.set('file', new File([await png()], 'capa.png', { type: 'image/png' }));
      const r = await friend.call('PUT', `/api/recommendations/${rec.id}/cover`, undefined, { body: f });
      expect(r.status).toBe(status);
      expect((await r.json()).code).toBe(code);
    }
    moderator.verdict = 'allow';
    expect(storage.objects.size).toBe(before);

    // Arquivo que não é imagem.
    const junk = new FormData();
    junk.set('file', new File([new TextEncoder().encode('nao sou imagem')], 'x.png', { type: 'image/png' }));
    expect((await friend.call('PUT', `/api/recommendations/${rec.id}/cover`, undefined, { body: junk })).status).toBe(415);

    // Conversa: participante comenta, visitante não vê.
    const comment = await friend.call('POST', `/api/recommendations/${rec.id}/comments`, { body: 'Clássico!' });
    expect(comment.status).toBe(201);
    expect((await client().call('GET', `/api/recommendations/${rec.id}/comments`)).status).toBe(403);

    // Visitante vê o painel pelo link, sem conversa.
    const publicView = await (await client().call('GET', `/api/p/${panel.inviteCode}`)).json();
    expect(publicView.viewer.role).toBe('visitor');
    expect(publicView.recommendations[0].cover.url).toBe(`https://cdn.test/${coverRef}`);
    expect(publicView.recommendations[0].commentCount).toBeNull();

    // Prévia do link: meta tags e noindex.
    const html = await client().call('GET', `/p/${panel.inviteCode}`);
    expect(html.status).toBe(200);
    expect(html.headers.get('x-robots-tag')).toContain('noindex');
    const text = await html.text();
    expect(text).toContain('og:title" content="12 for 12 de 2027 · 12 for 12"');
    expect(text).toContain('1 de 12 jogos');
    expect((await client().call('GET', '/p/codigo-inexistente')).status).toBe(404);
  });

  it('erros previsíveis em JSON', async () => {
    const u = await signUp();
    expect((await u.call('GET', '/api/panels/nao-e-uuid')).status).toBe(404);
    expect((await u.call('GET', '/api/nada')).status).toBe(404);
    const bad = await u.call('POST', '/api/panels', { title: '' });
    expect(bad.status).toBe(400);
    expect((await bad.json()).code).toBe('VALIDATION');
    expect((await client().call('GET', '/api/panels')).status).toBe(401);
  });

  it('limite de tentativas grava no banco e bloqueia excesso de login', async () => {
    const limited = createApp({
      config: { APP_URL, RATE_LIMIT_ENABLED: true },
      // Aqui a chave vem do banco, como em produção sem BETTER_AUTH_SECRET.
      authSecret: (db) => loadOrCreateSecret(db, 'better_auth_secret'),
      emailEnabled: true,
      openDb: () => ({ db, close: async () => {} }),
      makeCatalog: () => catalog,
      steamStore,
      alternativeCovers: null,
      storage,
      moderator,
      mailer,
      log: silentLogger,
      loadIndexHtml: async () => '',
    });
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await limited.request('/api/auth/sign-in/email', {
        method: 'POST',
        headers: { Origin: APP_URL, 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.7' },
        body: JSON.stringify({ email: 'ninguem@test.dev', password: 'errada-123456' }),
      });
      statuses.push(res.status);
    }
    expect(statuses).not.toContain(500);
    expect(statuses).toContain(429);
    const rows = await db.select().from(rateLimit);
    expect(rows.length).toBeGreaterThan(0);
  });

  it('excluir a conta apaga os painéis dela e anonimiza o resto', async () => {
    const leaving = await signUp();
    const host = await signUp();
    const own = await (await leaving.call('POST', '/api/panels', { title: 'Meu' })).json();
    const hostPanel = await (await host.call('POST', '/api/panels', { title: 'Do host' })).json();
    await leaving.call('GET', `/api/p/${hostPanel.inviteCode}`);
    const rec = await (
      await leaving.call('POST', `/api/panels/${hostPanel.id}/recommendations`, { game: { kind: 'manual', title: 'Fez' } })
    ).json();

    const del = await leaving.call('POST', '/api/auth/delete-user', { password: 'senha-forte-123' });
    expect(del.status).toBe(200);

    expect(await db.select().from(panels).where(eq(panels.id, own.id))).toHaveLength(0);
    const [row] = await db.select().from(recommendations).where(eq(recommendations.id, rec.id));
    expect(row!.authorId).toBeNull();
  });
});
