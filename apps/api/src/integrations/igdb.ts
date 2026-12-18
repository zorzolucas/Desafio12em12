import { eq } from 'drizzle-orm';
import { AppError } from '@12for12/shared';
import { appCache, type Database } from '@12for12/db';
import type { GameCatalog, IgdbGame as CatalogGameIgdb, Logger } from '../ports.ts';

const TOKEN_KEY = 'twitch_app_token';
const STEAM_SOURCE = 1; // Steam em external_games (external_game_source / category)
// Conferir na documentação oficial do IGDB: external_games.category foi substituído
// por external_game_source; pedimos os dois e aceitamos o que vier.
const FIELDS =
  'name,cover.image_id,first_release_date,platforms,external_games.uid,external_games.external_game_source,external_games.category';

type IgdbGame = {
  id: number;
  name: string;
  cover?: { image_id?: string };
  first_release_date?: number;
  platforms?: number[];
  external_games?: { uid?: string; external_game_source?: number; category?: number }[];
};

export function toCatalogGame(g: IgdbGame): CatalogGameIgdb {
  const steam = g.external_games?.find((e) => (e.external_game_source ?? e.category) === STEAM_SOURCE);
  const steamAppId = steam?.uid && /^\d+$/.test(steam.uid) ? Number(steam.uid) : null;
  return {
    source: 'igdb',
    igdbId: g.id,
    title: g.name,
    coverImageId: g.cover?.image_id ?? null,
    steamAppId,
    platformIds: g.platforms ?? [],
    releaseYear: g.first_release_date ? new Date(g.first_release_date * 1000).getUTCFullYear() : null,
  };
}

const escapeApicalypse = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

/**
 * Catálogo do IGDB. O token da Twitch (client credentials) fica em app_cache,
 * porque cada invocação serverless começa sem memória.
 */
export class IgdbCatalog implements GameCatalog {
  constructor(
    private readonly opts: {
      clientId: string;
      clientSecret: string;
      db: Database;
      log: Logger;
      fetch?: typeof fetch;
    },
  ) {}

  private get http() {
    return this.opts.fetch ?? fetch;
  }

  private async token(forceRefresh = false): Promise<string> {
    const { db } = this.opts;
    if (!forceRefresh) {
      const [cached] = await db.select().from(appCache).where(eq(appCache.key, TOKEN_KEY)).limit(1);
      if (cached && cached.expiresAt.getTime() > Date.now() + 60_000) return cached.value;
    }
    const url = new URL('https://id.twitch.tv/oauth2/token');
    url.searchParams.set('client_id', this.opts.clientId);
    url.searchParams.set('client_secret', this.opts.clientSecret);
    url.searchParams.set('grant_type', 'client_credentials');
    const res = await this.http(url, { method: 'POST', signal: AbortSignal.timeout(8_000) });
    if (!res.ok) {
      this.opts.log.error('Falha ao obter token da Twitch', { status: res.status });
      throw new AppError('UPSTREAM_UNAVAILABLE', 'Catálogo de jogos indisponível');
    }
    const body = (await res.json()) as { access_token: string; expires_in: number };
    const expiresAt = new Date(Date.now() + body.expires_in * 1000);
    await db
      .insert(appCache)
      .values({ key: TOKEN_KEY, value: body.access_token, expiresAt })
      .onConflictDoUpdate({ target: appCache.key, set: { value: body.access_token, expiresAt } });
    return body.access_token;
  }

  private async query(apicalypse: string, retried = false): Promise<IgdbGame[]> {
    const token = await this.token(retried);
    let res: Response;
    try {
      res = await this.http('https://api.igdb.com/v4/games', {
        method: 'POST',
        headers: { 'Client-ID': this.opts.clientId, Authorization: `Bearer ${token}`, Accept: 'application/json' },
        body: apicalypse,
        signal: AbortSignal.timeout(8_000),
      });
    } catch (error) {
      this.opts.log.error('IGDB não respondeu', { error });
      throw new AppError('UPSTREAM_UNAVAILABLE', 'Catálogo de jogos indisponível');
    }
    if (res.status === 401 && !retried) return this.query(apicalypse, true);
    if (!res.ok) {
      this.opts.log.error('IGDB recusou a consulta', { status: res.status, body: await res.text() });
      throw new AppError('UPSTREAM_UNAVAILABLE', 'Catálogo de jogos indisponível');
    }
    return (await res.json()) as IgdbGame[];
  }

  async search(query: string): Promise<CatalogGameIgdb[]> {
    const rows = await this.query(`search "${escapeApicalypse(query)}"; fields ${FIELDS}; limit 12;`);
    return rows.map(toCatalogGame);
  }

  async getById(igdbId: number): Promise<CatalogGameIgdb | null> {
    if (!Number.isInteger(igdbId) || igdbId <= 0) return null;
    const rows = await this.query(`fields ${FIELDS}; where id = ${igdbId}; limit 1;`);
    return rows[0] ? toCatalogGame(rows[0]) : null;
  }
}
