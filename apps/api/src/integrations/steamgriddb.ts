import type { AlternativeCovers, CoverOption, Logger } from '../ports.ts';

type SgdbResponse<T> = { success: boolean; data?: T };
type SgdbGrid = { id: number; url: string; thumb?: string; width?: number; height?: number };

/**
 * Capas alternativas do SteamGridDB, só no formato 600x900 dos cards.
 * Sem filtro nosso de conteúdo: vale o padrão da API (decisão do projeto).
 */
export class SteamGridDbCovers implements AlternativeCovers {
  private readonly base = 'https://www.steamgriddb.com/api/v2';

  constructor(private readonly opts: { apiKey: string; log: Logger; fetch?: typeof fetch }) {}

  private async get<T>(path: string): Promise<T | null> {
    const http = this.opts.fetch ?? fetch;
    try {
      const res = await http(`${this.base}${path}`, {
        headers: { Authorization: `Bearer ${this.opts.apiKey}` },
        signal: AbortSignal.timeout(6_000),
      });
      if (!res.ok) return null;
      const body = (await res.json()) as SgdbResponse<T>;
      return body.success ? (body.data ?? null) : null;
    } catch (error) {
      this.opts.log.warn('SteamGridDB não respondeu', { path, error });
      return null;
    }
  }

  async find(input: { title: string; steamAppId: number | null }): Promise<CoverOption[]> {
    let gridsPath: string | null = null;
    if (input.steamAppId) {
      gridsPath = `/grids/steam/${input.steamAppId}`;
    } else {
      const matches = await this.get<{ id: number }[]>(`/search/autocomplete/${encodeURIComponent(input.title)}`);
      if (matches?.[0]) gridsPath = `/grids/game/${matches[0].id}`;
    }
    if (!gridsPath) return [];
    const grids = await this.get<SgdbGrid[]>(`${gridsPath}?dimensions=600x900&types=static`);
    return (grids ?? []).slice(0, 12).map((g) => ({ source: 'steamgriddb' as const, ref: g.url, url: g.thumb ?? g.url }));
  }
}
