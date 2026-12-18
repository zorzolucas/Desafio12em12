// Substitutos usados só pelo dev-server quando faltam as chaves externas.
// Nunca são usados em produção (src/vercel.ts não importa este arquivo).
import type { GameCatalog, IgdbGame, ImageModerator, Logger, ObjectStorage } from '../ports.ts';

const fixtures: [number, string, number][] = [
  [1, 'Outer Wilds', 2019],
  [2, 'Hades', 2020],
  [3, 'Hades II', 2025],
  [4, 'Disco Elysium', 2019],
  [5, 'Celeste', 2018],
  [6, 'Hollow Knight', 2017],
  [7, 'Hollow Knight: Silksong', 2025],
  [8, 'Persona 5 Royal', 2019],
  [9, 'Okami HD', 2017],
  [10, 'Tunic', 2022],
  [11, 'The Witcher 3: Wild Hunt', 2015],
  [12, 'God of War', 2005],
  [13, 'God of War', 2018],
  [14, 'Baldur’s Gate 3', 2023],
  [15, 'Elden Ring', 2022],
  [16, 'Final Fantasy VII Remake', 2020],
  [17, 'Chrono Trigger', 1995],
  [18, 'Inscryption', 2021],
  [19, 'Return of the Obra Dinn', 2018],
  [20, 'Animal Well', 2024],
];

/** Catálogo de exemplo, sem capas (o card gerado aparece no lugar). */
export class FixtureCatalog implements GameCatalog {
  private readonly games: IgdbGame[] = fixtures.map(([igdbId, title, releaseYear]) => ({
    source: 'igdb' as const,
    igdbId,
    title,
    releaseYear,
    coverImageId: null,
    steamAppId: null,
    platformIds: [6],
  }));

  async search(query: string) {
    const q = query.toLowerCase();
    return this.games.filter((g) => g.title.toLowerCase().includes(q)).slice(0, 12);
  }

  async getById(igdbId: number) {
    return this.games.find((g) => g.igdbId === igdbId) ?? null;
  }
}

/** Capas enviadas ficam na memória e são servidas em /dev-uploads/. */
export class MemoryStorage implements ObjectStorage {
  readonly objects = new Map<string, { body: Uint8Array; contentType: string }>();

  async put(key: string, body: Uint8Array, contentType: string) {
    this.objects.set(key, { body, contentType });
  }

  async delete(keys: string[]) {
    for (const key of keys) this.objects.delete(key);
  }

  publicUrl(key: string) {
    return `/dev-uploads/${key}`;
  }
}

export function permissiveModerator(log: Logger): ImageModerator {
  let warned = false;
  return {
    async check() {
      if (!warned) {
        log.warn('[dev] OPENAI_API_KEY ausente: moderação liberando tudo neste servidor local');
        warned = true;
      }
      return { allowed: true };
    },
  };
}
