import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateRecommendationInput,
  ExternalCoverInput,
  GameRefInput,
  PanelStatus,
  ProgressInput,
} from '@12for12/shared';
import { ApiError, client, unwrap } from './api.ts';

export const qk = {
  me: ['me'] as const,
  myPanels: ['panels', 'mine'] as const,
  panels: ['panel'] as const,
  panelById: (id: string) => ['panel', 'id', id] as const,
  panelByCode: (code: string) => ['panel', 'code', code] as const,
  members: (panelId: string) => ['members', panelId] as const,
  comments: (recId: string) => ['comments', recId] as const,
  platforms: ['platforms'] as const,
  search: (q: string) => ['search', q] as const,
  covers: (key: string) => ['covers', key] as const,
};

// ---- Leituras ----

/** null quando não há sessão. */
export const fetchMe = () => unwrap(client.api.me.$get());
export type Me = NonNullable<Awaited<ReturnType<typeof fetchMe>>>;

export const fetchPanelById = (id: string) => unwrap(client.api.panels[':id'].$get({ param: { id } }));
export const fetchPanelByCode = (code: string) => unwrap(client.api.p[':code'].$get({ param: { code } }));
export type PanelData = Awaited<ReturnType<typeof fetchPanelById>>;
export type Rec = PanelData['recommendations'][number];

export const fetchMyPanels = () => unwrap(client.api.panels.$get());
export type PanelSummary = Awaited<ReturnType<typeof fetchMyPanels>>[number];

export const fetchComments = (id: string) => unwrap(client.api.recommendations[':id'].comments.$get({ param: { id } }));
export type Comment = Awaited<ReturnType<typeof fetchComments>>[number];

export const fetchMembers = (id: string) => unwrap(client.api.panels[':id'].members.$get({ param: { id } }));
export type Member = Awaited<ReturnType<typeof fetchMembers>>[number];

export const searchGames = (q: string) => unwrap(client.api.games.search.$get({ query: { q } }));
export type CatalogGame = Awaited<ReturnType<typeof searchGames>>[number];

export const fetchCoverOptions = (input: { igdbId?: number; steamAppId?: number; title?: string }) =>
  unwrap(
    client.api.games.covers.$get({
      query: {
        ...(input.igdbId !== undefined ? { igdbId: input.igdbId } : {}),
        ...(input.steamAppId !== undefined ? { steamAppId: input.steamAppId } : {}),
        ...(input.title !== undefined ? { title: input.title } : {}),
      },
    }),
  );
export type CoverOption = Awaited<ReturnType<typeof fetchCoverOptions>>['options'][number];

export function useMe() {
  return useQuery({ queryKey: qk.me, queryFn: fetchMe, staleTime: 60_000 });
}

export function useMyPanels(enabled: boolean) {
  return useQuery({ queryKey: qk.myPanels, queryFn: fetchMyPanels, enabled });
}

export function usePanelById(id: string) {
  return useQuery({ queryKey: qk.panelById(id), queryFn: () => fetchPanelById(id), retry: false });
}

export function usePanelByCode(code: string) {
  return useQuery({ queryKey: qk.panelByCode(code), queryFn: () => fetchPanelByCode(code), retry: false });
}

export function useComments(recId: string, enabled: boolean) {
  return useQuery({ queryKey: qk.comments(recId), queryFn: () => fetchComments(recId), enabled });
}

export function useMembers(panelId: string, enabled: boolean) {
  return useQuery({ queryKey: qk.members(panelId), queryFn: () => fetchMembers(panelId), enabled });
}

export function usePlatforms() {
  return useQuery({
    queryKey: qk.platforms,
    queryFn: () => unwrap(client.api.platforms.$get()),
    staleTime: Infinity,
  });
}

export function useGameSearch(q: string) {
  const term = q.trim();
  return useQuery({
    queryKey: qk.search(term),
    queryFn: () => searchGames(term),
    enabled: term.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
  });
}

export function useCoverOptions(input: { igdbId?: number; steamAppId?: number; title?: string } | null) {
  const key = !input
    ? 'none'
    : input.igdbId !== undefined
      ? `igdb:${input.igdbId}`
      : input.steamAppId !== undefined
        ? `steam:${input.steamAppId}`
        : `title:${input.title}`;
  return useQuery({
    queryKey: qk.covers(key),
    queryFn: () => fetchCoverOptions(input!),
    enabled: input !== null,
    staleTime: 10 * 60_000,
  });
}

// ---- Escritas ----

/** Toda escrita no painel invalida as duas formas de abri-lo (por ID e por link). */
function useInvalidatePanels() {
  const queryClient = useQueryClient();
  return () => Promise.all([
    queryClient.invalidateQueries({ queryKey: qk.panels }),
    queryClient.invalidateQueries({ queryKey: qk.myPanels }),
  ]);
}

export function useCreatePanel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (title: string) => unwrap(client.api.panels.$post({ json: { title } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: qk.myPanels }),
  });
}

export function useUpdatePanel(panelId: string) {
  const invalidate = useInvalidatePanels();
  return useMutation({
    mutationFn: (json: { title?: string; status?: PanelStatus }) =>
      unwrap(client.api.panels[':id'].$patch({ param: { id: panelId }, json })),
    onSuccess: invalidate,
  });
}

export function useDeletePanel(panelId: string) {
  const invalidate = useInvalidatePanels();
  return useMutation({
    mutationFn: (confirmTitle: string) =>
      unwrap(client.api.panels[':id'].$delete({ param: { id: panelId }, json: { confirmTitle } })),
    onSuccess: invalidate,
  });
}

export function useRotateInviteCode(panelId: string) {
  const invalidate = useInvalidatePanels();
  return useMutation({
    mutationFn: () => unwrap(client.api.panels[':id']['invite-code'].$post({ param: { id: panelId } })),
    onSuccess: invalidate,
  });
}

export function useReorder(panelId: string) {
  const invalidate = useInvalidatePanels();
  return useMutation({
    mutationFn: (recommendationIds: string[]) =>
      unwrap(client.api.panels[':id'].order.$put({ param: { id: panelId }, json: { recommendationIds } })),
    onSuccess: invalidate,
  });
}

export function useBanMember(panelId: string) {
  const queryClient = useQueryClient();
  const invalidate = useInvalidatePanels();
  return useMutation({
    mutationFn: (userId: string) =>
      unwrap(client.api.panels[':id'].bans[':userId'].$post({ param: { id: panelId, userId } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: qk.members(panelId) });
      await invalidate();
    },
  });
}

async function uploadCover(recId: string, file: File) {
  return unwrap(client.api.recommendations[':id'].cover.$put({ param: { id: recId }, form: { file } }));
}

export type CoverChoice = { kind: 'external'; cover: ExternalCoverInput } | { kind: 'upload'; file: File } | { kind: 'default' };

/** Cria a recomendação; se a capa for upload, envia em seguida. */
export function useCreateRecommendation(panelId: string) {
  const invalidate = useInvalidatePanels();
  return useMutation({
    mutationFn: async ({ game, cover }: { game: GameRefInput; cover: CoverChoice }) => {
      const json: CreateRecommendationInput = { game, ...(cover.kind === 'external' ? { cover: cover.cover } : {}) };
      const rec = await unwrap(client.api.panels[':id'].recommendations.$post({ param: { id: panelId }, json }));
      if (cover.kind === 'upload') {
        try {
          await uploadCover(rec.id, cover.file);
        } catch (error) {
          await invalidate();
          throw new ApiError(
            error instanceof ApiError ? error.status : 0,
            'COVER_FAILED_AFTER_CREATE',
            `Recomendação feita, mas a capa não foi enviada: ${error instanceof Error ? error.message : 'tente de novo'}`,
          );
        }
      }
      return rec;
    },
    onSuccess: invalidate,
  });
}

/** Troca jogo e/ou capa de uma recomendação existente. */
export function useUpdateRecommendation(recId: string) {
  const invalidate = useInvalidatePanels();
  return useMutation({
    mutationFn: async ({ game, cover }: { game?: GameRefInput; cover: CoverChoice }) => {
      const external = cover.kind === 'external' ? cover.cover : undefined;
      if (game || external) {
        await unwrap(
          client.api.recommendations[':id'].$patch({
            param: { id: recId },
            json: { ...(game ? { game } : {}), ...(external ? { cover: external } : {}) },
          }),
        );
      }
      if (cover.kind === 'upload') await uploadCover(recId, cover.file);
    },
    onSettled: invalidate,
  });
}

export function useRemoveRecommendation(recId: string) {
  const invalidate = useInvalidatePanels();
  return useMutation({
    mutationFn: () => unwrap(client.api.recommendations[':id'].$delete({ param: { id: recId } })),
    onSuccess: invalidate,
  });
}

export function useUpdateProgress(recId: string) {
  const invalidate = useInvalidatePanels();
  return useMutation({
    mutationFn: (json: ProgressInput) =>
      unwrap(client.api.recommendations[':id'].progress.$patch({ param: { id: recId }, json })),
    onSuccess: invalidate,
  });
}

export function useCommentMutations(recId: string) {
  const queryClient = useQueryClient();
  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: qk.comments(recId) });
    await queryClient.invalidateQueries({ queryKey: qk.panels });
  };
  return {
    create: useMutation({
      mutationFn: (body: string) =>
        unwrap(client.api.recommendations[':id'].comments.$post({ param: { id: recId }, json: { body } })),
      onSuccess: invalidate,
    }),
    edit: useMutation({
      mutationFn: ({ id, body }: { id: string; body: string }) =>
        unwrap(client.api.comments[':id'].$patch({ param: { id }, json: { body } })),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: string) => unwrap(client.api.comments[':id'].$delete({ param: { id } })),
      onSuccess: invalidate,
    }),
  };
}

export function useUpdateHandle() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (handle: string) => unwrap(client.api.me.$patch({ json: { handle } })),
    onSuccess: () => queryClient.invalidateQueries(),
  });
}
