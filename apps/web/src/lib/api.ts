import { hc } from 'hono/client';
import type { AppType } from '@12for12/api/app-type';

/** Cliente tipado pelas rotas do Hono. Mesmo domínio: cookies vão juntos. */
export const client = hc<AppType>('/', { init: { credentials: 'include' } });

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

type Body<R> = R extends { json(): Promise<infer T> } ? T : never;

/** Resolve a resposta do hc: corpo tipado no sucesso, ApiError com o código da API na falha. */
export async function unwrap<R extends { ok: boolean; status: number; json(): Promise<unknown> }>(
  request: Promise<R>,
): Promise<Body<R>> {
  let res: R;
  try {
    res = await request;
  } catch {
    throw new ApiError(0, 'NETWORK', 'Sem conexão com o servidor. Confira sua internet e tente de novo.');
  }
  if (!res.ok) {
    let body: { code?: string; message?: string } = {};
    try {
      body = (await res.json()) as typeof body;
    } catch {
      // corpo vazio ou não-JSON
    }
    throw new ApiError(res.status, body.code ?? 'UNKNOWN', body.message ?? 'Algo deu errado. Tente de novo.');
  }
  if (res.status === 204) return undefined as Body<R>;
  return (await res.json()) as Body<R>;
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    return error.message;
  }
  return 'Algo deu errado. Tente de novo.';
}
