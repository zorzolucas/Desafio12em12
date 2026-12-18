import { z } from 'zod';

export const MAX_RECOMMENDATIONS = 12;
export const MAX_UPLOAD_BYTES = Math.floor(4.5 * 1024 * 1024); // limite de corpo das Vercel Functions
export const MAX_SOURCE_FILE_BYTES = 5 * 1024 * 1024; // limite do arquivo escolhido no navegador
export const COVER_WIDTH = 600;
export const COVER_HEIGHT = 900;

export const panelStatuses = ['collecting', 'in_progress', 'finished'] as const;
export type PanelStatus = (typeof panelStatuses)[number];

export const gameStatuses = ['not_started', 'playing', 'completed', 'dropped'] as const;
export type GameStatus = (typeof gameStatuses)[number];

export const externalCoverSources = ['igdb', 'steam', 'steamgriddb'] as const;
export const coverSources = [...externalCoverSources, 'upload'] as const;
export type CoverSource = (typeof coverSources)[number];

export const handleSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,20}$/, 'Use de 3 a 20 caracteres: letras minúsculas, números ou _');

const panelTitle = z.string().trim().min(1).max(80);

export const createPanelInput = z.object({ title: panelTitle });

export const updatePanelInput = z
  .object({
    title: panelTitle.optional(),
    status: z.enum(panelStatuses).optional(),
  })
  .refine((v) => v.title !== undefined || v.status !== undefined, 'Nada para atualizar');

export const deletePanelInput = z.object({ confirmTitle: z.string() });

export const reorderInput = z.object({
  recommendationIds: z.array(z.uuid()).max(MAX_RECOMMENDATIONS),
});

export const gameRefInput = z.discriminatedUnion('kind', [
  /** Jogo do IGDB. */
  z.object({ kind: z.literal('catalog'), igdbId: z.int().positive() }),
  /** Jogo da loja da Steam (busca sem chave, usada quando o IGDB não está configurado). */
  z.object({ kind: z.literal('steam'), steamAppId: z.int().positive() }),
  z.object({ kind: z.literal('manual'), title: z.string().trim().min(1).max(120) }),
]);
export type GameRefInput = z.infer<typeof gameRefInput>;

export const externalCoverInput = z.object({
  source: z.enum(externalCoverSources),
  ref: z.string().trim().min(1).max(500),
});
export type ExternalCoverInput = z.infer<typeof externalCoverInput>;

export const createRecommendationInput = z.object({
  game: gameRefInput,
  cover: externalCoverInput.optional(),
});
export type CreateRecommendationInput = z.infer<typeof createRecommendationInput>;

export const updateRecommendationInput = z
  .object({
    game: gameRefInput.optional(),
    cover: externalCoverInput.optional(),
  })
  .refine((v) => v.game !== undefined || v.cover !== undefined, 'Nada para atualizar');
export type UpdateRecommendationInput = z.infer<typeof updateRecommendationInput>;

export const progressInput = z.object({
  status: z.enum(gameStatuses).optional(),
  /** Meias-estrelas: 0 a 10 (exibido como valor / 2). */
  rating: z.int().min(0).max(10).nullable().optional(),
  review: z.string().trim().max(5000).nullable().optional(),
  minutesPlayed: z.int().min(0).max(1_000_000).nullable().optional(),
  platformId: z.int().positive().nullable().optional(),
});
export type ProgressInput = z.infer<typeof progressInput>;

export const commentInput = z.object({ body: z.string().trim().min(1).max(2000) });

export const updateMeInput = z.object({ handle: handleSchema });

export const gameSearchQuery = z.object({ q: z.string().trim().min(2).max(100) });

/** Converte meias-estrelas (0–10) em estrelas (0–5). */
export const ratingToStars = (rating: number) => rating / 2;
