import { describe, expect, it } from 'vitest';
import { evaluateModeration } from '../src/integrations/moderation.ts';
import { toCatalogGame } from '../src/integrations/igdb.ts';
import { injectMeta } from '../src/og.ts';
import { validateExternalCover } from '../src/domain/covers.ts';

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
