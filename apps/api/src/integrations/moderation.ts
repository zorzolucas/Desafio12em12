import { AppError } from '@12for12/shared';
import type { ImageModerator, Logger, ModerationVerdict } from '../ports.ts';

export type ModerationThresholds = { sexual: number; violence: number };

type OpenAiResult = {
  categories?: Record<string, boolean>;
  category_scores?: Record<string, number>;
};

/** Regra pura, testável sem rede: conteúdo sexual e violência acima do limite bloqueiam. */
export function evaluateModeration(result: OpenAiResult, thresholds: ModerationThresholds): ModerationVerdict {
  const scores = result.category_scores ?? {};
  const flags = result.categories ?? {};
  const blocked: string[] = [];
  if (flags['sexual/minors']) blocked.push('sexual/minors');
  if ((scores['sexual'] ?? 0) >= thresholds.sexual) blocked.push('sexual');
  const violence = Math.max(scores['violence'] ?? 0, scores['violence/graphic'] ?? 0);
  if (violence >= thresholds.violence) blocked.push('violence');
  return blocked.length === 0 ? { allowed: true } : { allowed: false, categories: blocked };
}

/** OpenAI omni-moderation. Qualquer falha vira MODERATION_UNAVAILABLE: na dúvida, não publica. */
export class OpenAiImageModerator implements ImageModerator {
  constructor(
    private readonly opts: { apiKey: string; thresholds: ModerationThresholds; log: Logger; fetch?: typeof fetch },
  ) {}

  async check(image: Uint8Array, mimeType: string): Promise<ModerationVerdict> {
    const http = this.opts.fetch ?? fetch;
    const dataUrl = `data:${mimeType};base64,${Buffer.from(image).toString('base64')}`;
    let res: Response;
    try {
      res = await http('https://api.openai.com/v1/moderations', {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.opts.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'omni-moderation-latest',
          input: [{ type: 'image_url', image_url: { url: dataUrl } }],
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      this.opts.log.error('Moderação não respondeu', { error });
      throw new AppError('MODERATION_UNAVAILABLE', 'Moderação indisponível, tente de novo em instantes');
    }
    if (!res.ok) {
      this.opts.log.error('Moderação recusou a chamada', { status: res.status });
      throw new AppError('MODERATION_UNAVAILABLE', 'Moderação indisponível, tente de novo em instantes');
    }
    const body = (await res.json()) as { results?: OpenAiResult[] };
    const result = body.results?.[0];
    if (!result) throw new AppError('MODERATION_UNAVAILABLE', 'Moderação indisponível, tente de novo em instantes');
    return evaluateModeration(result, this.opts.thresholds);
  }
}

/** Sem chave configurada: recusa tudo, coerente com "na dúvida, não publica". */
export const unavailableModerator: ImageModerator = {
  async check() {
    throw new AppError('MODERATION_UNAVAILABLE', 'Moderação não configurada');
  },
};
