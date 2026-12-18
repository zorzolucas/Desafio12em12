import { describe, expect, it } from 'vitest';
import { evaluateModeration } from '../src/integrations/moderation.ts';
import { toCatalogGame } from '../src/integrations/igdb.ts';
import { injectMeta } from '../src/og.ts';
import { steamCoverUrl, validateExternalCover } from '../src/domain/covers.ts';
import { parseAppDetails, parseSearch, SteamStoreClient } from '../src/integrations/steam.ts';
import { silentLogger } from './helpers.ts';

const thresholds = { sexual: 0.5, violence: 0.5 };

describe('evaluateModeration', () => {
  it('libera abaixo do limite', () => {
    expect(evaluateModeration({ category_scores: { sexual: 0.2, violence: 0.49 } }, thresholds)).toEqual({ allowed: true });
  });

  it('bloqueia sexual, violência gráfica e qualquer sinal de menor', () => {
    expect(evaluateModeration({ category_scores: { sexual: 0.9 } }, thresholds)).toEqual({
      allowed: false,
      categories: ['sexual'],
    });
    expect(evaluateModeration({ category_scores: { 'violence/graphic': 0.7 } }, thresholds)).toEqual({
      allowed: false,
      categories: ['violence'],
    });
    expect(
      evaluateModeration({ categories: { 'sexual/minors': true }, category_scores: { sexual: 0.1 } }, thresholds),
    ).toEqual({ allowed: false, categories: ['sexual/minors'] });
  });
});

describe('toCatalogGame', () => {
  it('lê capa, ano e appid da Steam pelo campo novo ou antigo', () => {
    const base = { id: 1, name: 'Hades', cover: { image_id: 'co39vc' }, first_release_date: 1600300800, platforms: [6, 130] };
    expect(toCatalogGame({ ...base, external_games: [{ uid: '1145360', external_game_source: 1 }] })).toEqual({
      source: 'igdb',
      igdbId: 1,
      title: 'Hades',
      coverImageId: 'co39vc',
      steamAppId: 1145360,
      platformIds: [6, 130],
      releaseYear: 2020,
    });
    expect(toCatalogGame({ ...base, external_games: [{ uid: '1145360', category: 1 }] }).steamAppId).toBe(1145360);
    expect(toCatalogGame({ id: 2, name: 'Sem nada' }).steamAppId).toBeNull();
  });
});

describe('loja da Steam', () => {
  // Formatos copiados das respostas reais (dez/2026), encurtados.
  const asset = (id: number) =>
    `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/9f502d9a3ac6/capsule_sm_120.jpg?t=1797001238`;

  it('a busca pega o ID pelo caminho da imagem e ignora o que não é app', () => {
    const games = parseSearch({
      items: [
        { name: 'Hollow Knight', logo: asset(367520) },
        { name: 'Hollow Knight: Silksong', logo: asset(1030300) },
        { name: 'Pacote qualquer', logo: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/bundles/123/x.jpg' },
        { name: 'Hollow Knight', logo: asset(367520) },
        { name: '', logo: asset(5) },
      ],
    });
    expect(games.map((g) => [g.steamAppId, g.title])).toEqual([
      [367520, 'Hollow Knight'],
      [1030300, 'Hollow Knight: Silksong'],
    ]);
    expect(games[0]).toMatchObject({ source: 'steam', igdbId: null, coverImageId: null });
    expect(parseSearch({})).toEqual([]);
    const many = { items: Array.from({ length: 25 }, (_, i) => ({ name: `Jogo ${i}`, logo: asset(i + 1) })) };
    expect(parseSearch(many)).toHaveLength(10);
  });

  it('detalhes: só aceita jogo e lê o ano da data', () => {
    const details = (data: object, success = true) => ({ '1030300': { success, data } });
    expect(
      parseAppDetails(details({ type: 'game', name: 'Hollow Knight: Silksong', release_date: { date: '4 Sep, 2025' } }), 1030300),
    ).toMatchObject({ source: 'steam', steamAppId: 1030300, title: 'Hollow Knight: Silksong', releaseYear: 2025 });
    expect(parseAppDetails(details({ type: 'game', name: 'Em breve', release_date: { date: 'To be announced' } }), 1030300)?.releaseYear).toBeNull();
    expect(parseAppDetails(details({ type: 'music', name: 'Trilha sonora' }), 1030300)).toBeNull();
    expect(parseAppDetails(details({ type: 'dlc', name: 'DLC' }), 1030300)).toBeNull();
    expect(parseAppDetails({ '1030300': { success: false } }, 1030300)).toBeNull();
    expect(parseAppDetails(details({ type: 'game', name: 'Outro' }), 999)).toBeNull();
  });

  it('busca e detalhes usam os endereços públicos da loja, sem chave', async () => {
    const calls: string[] = [];
    const fakeFetch = (async (input: URL | RequestInfo) => {
      const url = String(input);
      calls.push(url);
      const body = url.includes('/search/results/')
        ? { items: [{ name: 'Hades', logo: asset(1145360) }] }
        : { '1145360': { success: true, data: { type: 'game', name: 'Hades', release_date: { date: '17 Sep, 2020' } } } };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    const store = new SteamStoreClient({ log: silentLogger, fetch: fakeFetch });
    expect((await store.search('hades'))[0]?.steamAppId).toBe(1145360);
    expect((await store.getByAppId(1145360))?.releaseYear).toBe(2020);
    expect(calls[0]).toContain('category1=998');
    expect(calls.every((u) => u.startsWith('https://store.steampowered.com/') && !/key=/i.test(u))).toBe(true);
  });

  it('loja fora do ar vira UPSTREAM_UNAVAILABLE', async () => {
    const down = new SteamStoreClient({ log: silentLogger, fetch: (async () => new Response('', { status: 502 })) as typeof fetch });
    await expect(down.search('hades')).rejects.toMatchObject({ code: 'UPSTREAM_UNAVAILABLE' });
    const offline = new SteamStoreClient({
      log: silentLogger,
      fetch: (async () => {
        throw new TypeError('fetch failed');
      }) as typeof fetch,
    });
    await expect(offline.getByAppId(1)).rejects.toMatchObject({ code: 'UPSTREAM_UNAVAILABLE' });
  });

  it('capa vertical em 600x900 e miniatura menor', () => {
    expect(steamCoverUrl(1030300)).toBe(
      'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1030300/library_600x900_2x.jpg',
    );
    expect(steamCoverUrl(1030300, 'small')).toMatch(/\/1030300\/library_600x900\.jpg$/);
  });
});

describe('injectMeta', () => {
  it('escapa o título do painel', () => {
    const html = injectMeta('<html><head><title>x</title></head></html>', {
      title: '"><script>alert(1)</script>',
      description: 'd',
      image: null,
      url: 'https://app.test/p/abc',
    });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&quot;&gt;&lt;script&gt;');
    expect(html).toContain('noindex');
  });
});

describe('validateExternalCover', () => {
  const game = {
    id: 'g',
    source: 'igdb' as const,
    igdbId: 1,
    steamAppId: 10,
    title: 't',
    normalizedTitle: 't',
    igdbCoverImageId: 'co1',
    igdbPlatformIds: [],
    releaseYear: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  it('aceita subdomínios do SteamGridDB só em https', () => {
    expect(validateExternalCover({ source: 'steamgriddb', ref: 'https://cdn2.steamgriddb.com/grid/a.png' }, game).source).toBe(
      'steamgriddb',
    );
    for (const ref of ['http://cdn2.steamgriddb.com/a.png', 'https://steamgriddb.com.evil.io/a.png', 'nao-e-url']) {
      expect(() => validateExternalCover({ source: 'steamgriddb', ref }, game)).toThrow();
    }
  });
});
