import type { ReactNode } from 'react';
import { MAX_RECOMMENDATIONS } from '@12for12/shared';
import { phaseLabel, statusLabel } from '../../lib/format.ts';
import type { PanelData, Rec } from '../../lib/queries.ts';
import { CoverArt, Stars, StatusChip } from '../game.tsx';

const authorLine = (rec: Rec) => (rec.author ? `por @${rec.author.handle}` : 'por usuário removido');

function FilledSlot({ rec, onSelect }: { rec: Rec; onSelect: (rec: Rec) => void }) {
  const label = [rec.game.title, authorLine(rec), statusLabel[rec.status]].join(', ');
  return (
    <button
      type="button"
      onClick={() => onSelect(rec)}
      aria-label={label}
      className="group relative block overflow-hidden rounded-md border border-line text-left outline-offset-4 transition-[border-color] hover:border-sunset-from"
    >
      <CoverArt title={rec.game.title} url={rec.cover?.url} />
      {rec.status !== 'not_started' && <StatusChip status={rec.status} className="absolute left-2 top-2" />}
      {rec.commentCount !== null && rec.commentCount > 0 && (
        <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-ink/85 px-2 py-1 text-xs text-text">
          <svg viewBox="0 0 16 16" className="size-3" aria-hidden>
            <path d="M2 3h12v8H6l-3 3v-3H2z" fill="currentColor" />
          </svg>
          <span className="sr-only">Comentários:</span>
          {rec.commentCount}
        </span>
      )}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink via-ink/80 to-transparent px-2.5 pb-2.5 pt-10">
        {rec.rating !== null && <Stars rating={rec.rating} className="mb-1 text-sm" />}
        <p className="line-clamp-2 text-sm font-semibold leading-tight">{rec.game.title}</p>
        <p className="mt-0.5 truncate text-xs text-muted">{authorLine(rec)}</p>
      </div>
    </button>
  );
}

function EmptySlot({ canRecommend, onRecommend }: { canRecommend: boolean; onRecommend: () => void }) {
  if (!canRecommend) {
    return <div aria-hidden className="aspect-[2/3] rounded-md border border-line/60 bg-surface/40" />;
  }
  return (
    <button
      type="button"
      onClick={onRecommend}
      className="flex aspect-[2/3] flex-col items-center justify-center gap-2 rounded-md border border-dashed border-line bg-surface/40 text-muted transition-colors hover:border-sunset-from hover:text-text"
    >
      <span aria-hidden className="grid size-10 place-items-center rounded-full border border-current text-2xl leading-none">
        +
      </span>
      <span className="text-sm font-medium">Recomendar</span>
    </button>
  );
}

/** A faixa do pôster: o único lugar com o gradiente. */
function Band({ panel, actions }: { panel: PanelData; actions?: ReactNode }) {
  const filled = MAX_RECOMMENDATIONS - panel.slotsLeft;
  return (
    <div className="bg-sunset col-span-full flex flex-col gap-4 rounded-lg px-5 py-5 text-ink sm:flex-row sm:items-end sm:justify-between sm:px-7 sm:py-6">
      <div className="min-w-0">
        <h1
          className="text-[clamp(2rem,6vw,3.75rem)] font-extrabold leading-[0.9] tracking-tight [overflow-wrap:anywhere]"
          style={{ fontVariationSettings: '"wdth" 80' }}
        >
          {panel.title}
        </h1>
        <p className="mt-3 text-[15px] font-medium">
          Painel de @{panel.owner.handle}, {filled} de {MAX_RECOMMENDATIONS} jogos, {phaseLabel[panel.status].toLowerCase()}
        </p>
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Board({
  panel,
  canRecommend,
  onSelect,
  onRecommend,
  bandActions,
}: {
  panel: PanelData;
  canRecommend: boolean;
  onSelect: (rec: Rec) => void;
  onRecommend: () => void;
  bandActions?: ReactNode;
}) {
  const slots: (Rec | null)[] = [
    ...panel.recommendations,
    ...Array.from({ length: Math.max(0, MAX_RECOMMENDATIONS - panel.recommendations.length) }, () => null),
  ];
  const renderSlot = (rec: Rec | null, i: number) =>
    rec ? (
      <FilledSlot key={rec.id} rec={rec} onSelect={onSelect} />
    ) : (
      <EmptySlot key={`empty-${i}`} canRecommend={canRecommend} onRecommend={onRecommend} />
    );

  return (
    <section aria-label="Jogos do painel" className="grid grid-cols-3 gap-3 sm:grid-cols-6 sm:gap-4">
      {slots.slice(0, 6).map(renderSlot)}
      <Band panel={panel} actions={bandActions} />
      {slots.slice(6).map((rec, i) => renderSlot(rec, i + 6))}
    </section>
  );
}
