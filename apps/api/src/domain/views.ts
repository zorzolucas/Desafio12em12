import { asc, count, eq, inArray } from 'drizzle-orm';
import { MAX_RECOMMENDATIONS, type CoverSource } from '@12for12/shared';
import { comments, games, platforms, recommendations, user, type Database } from '@12for12/db';
import type { Panel, Role } from './context.ts';
import { coverUrl } from './covers.ts';

export type RecommendationView = {
  id: string;
  position: number;
  /** null = usuário removido. */
  author: { id: string; handle: string } | null;
  game: {
    id: string;
    source: 'igdb' | 'steam' | 'manual';
    title: string;
    igdbId: number | null;
    steamAppId: number | null;
    releaseYear: number | null;
  };
  cover: { source: CoverSource; url: string } | null;
  status: 'not_started' | 'playing' | 'completed' | 'dropped';
  startedAt: Date | null;
  finishedAt: Date | null;
  /** Meias-estrelas, 0 a 10. */
  rating: number | null;
  review: string | null;
  minutesPlayed: number | null;
  platform: { id: number; name: string } | null;
  ownerEdited: boolean;
  /** Só para dono e participantes. */
  commentCount: number | null;
};

export type PanelView = {
  id: string;
  title: string;
  status: Panel['status'];
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
  owner: { id: string; handle: string };
  /** Só o dono vê o código do link. */
  inviteCode: string | null;
  viewer: { role: Role };
  slotsLeft: number;
  recommendations: RecommendationView[];
};

export async function buildPanelView(
  db: Database,
  panel: Panel,
  role: Role,
  uploadUrl: (key: string) => string,
): Promise<PanelView> {
  const [owner] = await db.select({ id: user.id, handle: user.handle }).from(user).where(eq(user.id, panel.ownerId));

  const rows = await db
    .select({
      rec: recommendations,
      game: games,
      authorHandle: user.handle,
      platformName: platforms.name,
    })
    .from(recommendations)
    .innerJoin(games, eq(games.id, recommendations.gameId))
    .leftJoin(user, eq(user.id, recommendations.authorId))
    .leftJoin(platforms, eq(platforms.id, recommendations.platformId))
    .where(eq(recommendations.panelId, panel.id))
    .orderBy(asc(recommendations.position));

  const counts = new Map<string, number>();
  if (role !== 'visitor' && rows.length > 0) {
    const grouped = await db
      .select({ recId: comments.recommendationId, total: count() })
      .from(comments)
      .where(inArray(comments.recommendationId, rows.map((r) => r.rec.id)))
      .groupBy(comments.recommendationId);
    for (const g of grouped) counts.set(g.recId, Number(g.total));
  }

  const recs: RecommendationView[] = rows.map(({ rec, game, authorHandle, platformName }) => {
    const url = coverUrl(rec.coverSource, rec.coverRef, uploadUrl);
    return {
      id: rec.id,
      position: rec.position,
      author: rec.authorId && authorHandle ? { id: rec.authorId, handle: authorHandle } : null,
      game: {
        id: game.id,
        source: game.source,
        title: game.title,
        igdbId: game.igdbId,
        steamAppId: game.steamAppId,
        releaseYear: game.releaseYear,
      },
      cover: rec.coverSource && url ? { source: rec.coverSource, url } : null,
      status: rec.status,
      startedAt: rec.startedAt,
      finishedAt: rec.finishedAt,
      rating: rec.rating,
      review: rec.review,
      minutesPlayed: rec.minutesPlayed,
      platform: rec.platformId && platformName ? { id: rec.platformId, name: platformName } : null,
      ownerEdited: rec.ownerEditedAt !== null,
      commentCount: role === 'visitor' ? null : (counts.get(rec.id) ?? 0),
    };
  });

  return {
    id: panel.id,
    title: panel.title,
    status: panel.status,
    startedAt: panel.startedAt,
    finishedAt: panel.finishedAt,
    createdAt: panel.createdAt,
    owner: { id: owner!.id, handle: owner!.handle },
    inviteCode: role === 'owner' ? panel.inviteCode : null,
    viewer: { role },
    slotsLeft: MAX_RECOMMENDATIONS - recs.length,
    recommendations: recs,
  };
}
