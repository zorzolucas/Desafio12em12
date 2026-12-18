import { useState, type KeyboardEvent } from 'react';
import type { GameStatus } from '@12for12/shared';
import { ratingText, statusLabel } from '../lib/format.ts';
import { cx } from './ui.tsx';

// ---------- Capa ----------

const tints = ['#272250', '#2b2456', '#231f4a', '#30285c', '#262046'];
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

/** Card gerado para jogo manual sem capa: o título é a própria arte. */
export function GeneratedCover({ title }: { title: string }) {
  // O contêiner não tem padding: as medidas em cqw do miolo se referem à largura inteira do card.
  return (
    <div
      className="size-full [container-type:inline-size]"
      style={{ backgroundColor: tints[hash(title) % tints.length] }}
      role="img"
      aria-label={`Capa gerada para ${title}`}
    >
      <div className="flex size-full flex-col justify-between p-[9cqw]">
        <span
          className="line-clamp-5 font-extrabold leading-[0.92] tracking-tight text-text [overflow-wrap:anywhere]"
          style={{ fontSize: '19cqw', fontVariationSettings: '"wdth" 75' }}
        >
          {title}
        </span>
        <span className="bg-sunset block h-[3cqw] w-2/5 rounded-full" />
      </div>
    </div>
  );
}

export function CoverArt({ title, url, className }: { title: string; url: string | null | undefined; className?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className={cx('relative aspect-[2/3] overflow-hidden bg-surface-2 [container-type:inline-size]', className)}>
      {url && !failed ? (
        <img
          src={url}
          alt={`Capa de ${title}`}
          loading="lazy"
          onError={() => setFailed(true)}
          className="size-full object-cover"
        />
      ) : (
        <GeneratedCover title={title} />
      )}
    </div>
  );
}

// ---------- Status ----------

const statusDot: Record<GameStatus, string> = {
  not_started: 'bg-muted',
  playing: 'bg-playing',
  completed: 'bg-done',
  dropped: 'bg-dropped',
};

export function StatusChip({ status, className }: { status: GameStatus; className?: string }) {
  return (
    <span
      className={cx(
        'inline-flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-full bg-ink/85 px-2.5 py-1 text-xs font-medium text-text backdrop-blur-sm',
        className,
      )}
    >
      <span aria-hidden className={cx('size-2 shrink-0 rounded-full', statusDot[status])} />
      <span className="truncate">{statusLabel[status]}</span>
    </span>
  );
}

// ---------- Estrelas ----------

function Star({ fill }: { fill: 'full' | 'half' | 'empty' }) {
  const path = 'M10 1.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L10 14.9l-5.2 2.7 1-5.8L1.6 7.7l5.8-.8z';
  return (
    <span className="relative inline-block size-[1em]">
      <svg viewBox="0 0 20 20" className="absolute inset-0 size-full text-line" aria-hidden>
        <path d={path} fill="currentColor" />
      </svg>
      {fill !== 'empty' && (
        <span className={cx('absolute inset-y-0 left-0 overflow-hidden', fill === 'half' ? 'w-1/2' : 'w-full')}>
          <svg viewBox="0 0 20 20" className="size-[1em] text-playing" aria-hidden>
            <path d={path} fill="currentColor" />
          </svg>
        </span>
      )}
    </span>
  );
}

const fillFor = (index: number, halfStars: number): 'full' | 'half' | 'empty' =>
  halfStars >= index * 2 + 2 ? 'full' : halfStars === index * 2 + 1 ? 'half' : 'empty';

export function Stars({ rating, className }: { rating: number; className?: string }) {
  return (
    <span role="img" aria-label={ratingText(rating)} className={cx('inline-flex gap-0.5', className)}>
      {[0, 1, 2, 3, 4].map((i) => (
        <Star key={i} fill={fillFor(i, rating)} />
      ))}
    </span>
  );
}

/**
 * Nota de 0 a 5 com meia estrela. Valor em meias-estrelas (0–10) ou null.
 * Teclado: setas mudam meia estrela, Home/End vão aos extremos, Delete limpa.
 */
export function RatingInput({
  value,
  onChange,
  label,
  disabled,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
  label: string;
  disabled?: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? value ?? 0;
  const set = (v: number) => onChange(Math.max(0, Math.min(10, v)));

  const onKeyDown = (e: KeyboardEvent) => {
    const current = value ?? 0;
    const actions: Record<string, () => void> = {
      ArrowRight: () => set(current + 1),
      ArrowUp: () => set(current + 1),
      ArrowLeft: () => set(current - 1),
      ArrowDown: () => set(current - 1),
      Home: () => set(0),
      End: () => set(10),
      Delete: () => onChange(null),
      Backspace: () => onChange(null),
    };
    const action = actions[e.key];
    if (action) {
      e.preventDefault();
      action();
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-disabled={disabled || undefined}
        aria-valuemin={0}
        aria-valuemax={5}
        aria-valuenow={value === null ? undefined : value / 2}
        aria-valuetext={value === null ? 'Sem nota' : ratingText(value)}
        onKeyDown={disabled ? undefined : onKeyDown}
        onMouseLeave={() => setHover(null)}
        className={cx('inline-flex gap-1 rounded-md text-3xl', disabled && 'opacity-60')}
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} className="relative">
            <Star fill={fillFor(i, shown)} />
            {!disabled &&
              [1, 2].map((half) => {
                const v = i * 2 + half;
                return (
                  <button
                    key={half}
                    type="button"
                    tabIndex={-1}
                    aria-label={ratingText(v)}
                    onMouseEnter={() => setHover(v)}
                    onClick={() => set(v)}
                    className={cx('absolute inset-y-0 w-1/2 cursor-pointer', half === 1 ? 'left-0' : 'right-0')}
                  />
                );
              })}
          </span>
        ))}
      </div>
      <span className="text-sm text-muted">{value === null ? 'Sem nota' : ratingText(value)}</span>
      {value !== null && !disabled && (
        <button type="button" onClick={() => onChange(null)} className="text-sm text-muted underline hover:text-text">
          Tirar nota
        </button>
      )}
    </div>
  );
}
