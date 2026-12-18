import { describe, expect, it } from 'vitest';
import { catalogKey, catalogRef, catalogThumb, hasCatalogCovers, lookupForCatalog, lookupForRec } from './games.ts';
import type { CatalogGame, Rec } from './queries.ts';

const igdb: CatalogGame = {
  source: 'igdb',
  igdbId: 1145360,
  title: 'Hades',
  coverImageId: 'co39vc',
  steamAppId: 1145360,
  platformIds: [6],
  releaseYear: 2020,
};
const steam: CatalogGame = {
  source: 'steam',
  igdbId: null,
  title: 'Hollow Knight: Silksong',
  coverImageId: null,
  steamAppId: 1030300,
  platformIds: [],
  releaseYear: null,
};

describe('jogos do catálogo no front', () => {
  it('monta a referência certa para cada origem', () => {
    expect(catalogRef(igdb)).toEqual({ kind: 'catalog', igdbId: 1145360 });
    expect(catalogRef(steam)).toEqual({ kind: 'steam', steamAppId: 1030300 });
  });

  it('não confunde o mesmo número em origens diferentes', () => {
    expect(catalogKey(igdb)).not.toBe(catalogKey({ ...steam, steamAppId: 1145360 }));
  });

  it('miniatura do IGDB ou da Steam; IGDB sem capa fica sem imagem', () => {
    expect(catalogThumb(igdb)).toContain('images.igdb.com');
    expect(catalogThumb(steam)).toContain('/1030300/library_600x900.jpg');
    expect(catalogThumb({ ...igdb, coverImageId: null })).toBeNull();
  });

  it('pede capas pelo ID da origem, e jogo manual só pelo título', () => {
    expect(lookupForCatalog(steam)).toEqual({ steamAppId: 1030300, title: 'Hollow Knight: Silksong' });
    const rec = (game: Partial<Rec['game']>) =>
      ({ id: 'g', title: 'X', igdbId: null, steamAppId: null, releaseYear: null, source: 'manual', ...game }) as Rec['game'];
    expect(lookupForRec(rec({ source: 'igdb', igdbId: 7, steamAppId: 9 }))).toEqual({ igdbId: 7, title: 'X' });
    expect(lookupForRec(rec({ source: 'steam', steamAppId: 9 }))).toEqual({ steamAppId: 9, title: 'X' });
    expect(lookupForRec(rec({}))).toEqual({ title: 'X' });
    expect(hasCatalogCovers({ title: 'X' })).toBe(false);
    expect(hasCatalogCovers({ steamAppId: 9, title: 'X' })).toBe(true);
  });
});
