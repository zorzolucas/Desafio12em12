import { asc, eq } from 'drizzle-orm';
import { MAX_RECOMMENDATIONS } from '@12for12/shared';
import { panels, recommendations, user, type Database } from '@12for12/db';
import { coverUrl } from './domain/covers.ts';

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export type OgMeta = { title: string; description: string; image: string | null; url: string };

/** Metadados públicos do painel para a prévia do link. Não cria participação. */
export async function panelOgMeta(
  db: Database,
  code: string,
  appUrl: string,
  uploadUrl: (key: string) => string,
): Promise<OgMeta | null> {
  const [panel] = await db
    .select({ id: panels.id, title: panels.title, ownerHandle: user.handle })
    .from(panels)
    .innerJoin(user, eq(user.id, panels.ownerId))
    .where(eq(panels.inviteCode, code))
    .limit(1);
  if (!panel) return null;
  const recs = await db
    .select({ coverSource: recommendations.coverSource, coverRef: recommendations.coverRef })
    .from(recommendations)
    .where(eq(recommendations.panelId, panel.id))
    .orderBy(asc(recommendations.position));
  const firstCover = recs.map((r) => coverUrl(r.coverSource, r.coverRef, uploadUrl)).find(Boolean) ?? null;
  return {
    title: `${panel.title} · 12 for 12`,
    description: `Desafio de @${panel.ownerHandle}: ${recs.length} de ${MAX_RECOMMENDATIONS} jogos recomendados pelos amigos.`,
    image: firstCover,
    url: `${appUrl.replace(/\/$/, '')}/p/${code}`,
  };
}

/** Injeta título, descrição, imagem e noindex no index.html da SPA. */
export function injectMeta(indexHtml: string, meta: OgMeta | null): string {
  const tags = [
    '<meta name="robots" content="noindex, nofollow">',
    ...(meta
      ? [
          `<meta property="og:type" content="website">`,
          `<meta property="og:title" content="${escapeHtml(meta.title)}">`,
          `<meta property="og:description" content="${escapeHtml(meta.description)}">`,
          `<meta property="og:url" content="${escapeHtml(meta.url)}">`,
          ...(meta.image ? [`<meta property="og:image" content="${escapeHtml(meta.image)}">`] : []),
          `<meta name="twitter:card" content="${meta.image ? 'summary_large_image' : 'summary'}">`,
        ]
      : []),
  ].join('\n    ');
  let html = indexHtml;
  if (meta) html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(meta.title)}</title>`);
  return html.includes('</head>') ? html.replace('</head>', `    ${tags}\n  </head>`) : `${tags}\n${html}`;
}

export const fallbackIndexHtml = `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>12 for 12</title>
  </head>
  <body><div id="root"></div></body>
</html>`;
