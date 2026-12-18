import { AppError } from '@12for12/shared';
import type { Logger, SteamGame, SteamStore } from '../ports.ts';

const STORE = 'https://store.steampowered.com';
const TIMEOUT_MS = 6000;
const MAX_RESULTS = 10;

type SearchResponse = { items?: { name?: string; logo?: string }[] };
type AppDetails = Record<
  string,
  { success?: boolean; data?: { type?: string; name?: string; release_date?: { date?: string } } }
>;

/**
 * Loja da Steam, sem chave. Dois endereços públicos da própria loja:
 * - /search/results?json=1 com category1=998 devolve só jogos (sem DLC, trilha ou pacote);
 *   o ID vem no caminho da imagem do resultado.
 * - /api/appdetails confirma no servidor que o ID é um jogo e traz nome e data.
 */
export class SteamStoreClient implements SteamStore {
  private readonly fetch: typeof fetch;
  private readonly log: Logger;

  constructor(opts: { log: Logger; fetch?: typeof fetch }) {
    this.log = opts.log;
    this.fetch = opts.fetch ?? fetch;
  }

  async search(query: string): Promise<SteamGame[]> {
    const url = new URL('/search/results/', STORE);
    url.search = new URLSearchParams({ term: query, category1: '998', json: '1', cc: 'BR', l: 'english' }).toString();
    const body = await this.get<SearchResponse>(url);
    return parseSearch(body);
  }

  async getByAppId(appId: number): Promise<SteamGame | null> {
    if (!Number.isInteger(appId) || appId <= 0) return null;
    const url = new URL('/api/appdetails', STORE);
    url.search = new URLSearchParams({ appids: String(appId), cc: 'BR', l: 'english', filters: 'basic,release_date' }).toString();
    const body = await this.get<AppDetails>(url);
    return parseAppDetails(body, appId);
  }

  private async get<T>(url: URL): Promise<T> {
    let res: Response;
    try {
      res = await this.fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      this.log.warn('Steam: sem resposta', { path: url.pathname, error: String(error) });
      throw new AppError('UPSTREAM_UNAVAILABLE', 'A loja da Steam não respondeu. Tente de novo ou cadastre à mão.');
    }
    if (!res.ok) {
      this.log.warn('Steam: resposta com erro', { path: url.pathname, status: res.status });
      throw new AppError('UPSTREAM_UNAVAILABLE', 'A loja da Steam não respondeu. Tente de novo ou cadastre à mão.');
    }
    return (await res.json()) as T;
  }
}

/** Resultados da busca: só apps (o ID sai do caminho /steam/apps/<id>/ da imagem), sem repetir. */
export function parseSearch(body: SearchResponse): SteamGame[] {
  const seen = new Set<number>();
  const games: SteamGame[] = [];
  for (const item of body.items ?? []) {
    const title = item.name?.trim();
    const id = Number(item.logo?.match(/\/steam\/apps\/(\d+)\//)?.[1]);
    if (!title || !Number.isInteger(id) || id <= 0 || seen.has(id)) continue;
    seen.add(id);
    games.push(steamGame(id, title, null));
    if (games.length === MAX_RESULTS) break;
  }
  return games;
}

export function parseAppDetails(body: AppDetails, appId: number): SteamGame | null {
  const entry = body[String(appId)];
  const data = entry?.success ? entry.data : undefined;
  const title = data?.name?.trim();
  if (!data || data.type !== 'game' || !title) return null;
  const year = Number(data.release_date?.date?.match(/\b(19|20)\d{2}\b/)?.[0]);
  return steamGame(appId, title, Number.isInteger(year) ? year : null);
}

const steamGame = (steamAppId: number, title: string, releaseYear: number | null): SteamGame => ({
  source: 'steam',
  igdbId: null,
  title,
  coverImageId: null,
  steamAppId,
  platformIds: [],
  releaseYear,
});
