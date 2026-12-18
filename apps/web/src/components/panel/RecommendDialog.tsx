import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import Cropper from 'react-easy-crop';
import { igdbCoverUrl, type GameRefInput } from '@12for12/shared';
import { errorMessage } from '../../lib/api.ts';
import { checkSourceFile, cropToFile, type PixelArea } from '../../lib/crop.ts';
import {
  useCoverOptions,
  useCreateRecommendation,
  useGameSearch,
  useUpdateRecommendation,
  type CatalogGame,
  type CoverChoice,
  type CoverOption,
  type Rec,
} from '../../lib/queries.ts';
import { toast, toastError } from '../../stores/toast.ts';
import { CoverArt, GeneratedCover } from '../game.tsx';
import { Button, Dialog, Field, FormError, Spinner, cx } from '../ui.tsx';

type Chosen = { kind: 'catalog'; game: CatalogGame } | { kind: 'manual'; title: string };

const sourceName: Record<CoverOption['source'], string> = {
  igdb: 'IGDB',
  steam: 'Steam',
  steamgriddb: 'SteamGridDB',
};

/** URL temporária de um arquivo, criada e revogada no mesmo efeito (seguro no StrictMode). */
function useObjectUrl(file: File | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) return setUrl(null);
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}

function useDebounced<T>(value: T, ms: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

// ---------- Passo 1: o jogo ----------

function GamePicker({ onPick }: { onPick: (chosen: Chosen) => void }) {
  const [term, setTerm] = useState('');
  const [manual, setManual] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const debounced = useDebounced(term, 300);
  const search = useGameSearch(debounced);
  const listId = useId();

  if (manual) {
    return (
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (manualTitle.trim()) onPick({ kind: 'manual', title: manualTitle.trim() });
        }}
      >
        <p className="text-muted">
          Use quando o jogo não existe no catálogo, como um indie pequeno ou um jogo de game jam.
        </p>
        <Field label="Nome do jogo" value={manualTitle} onChange={(e) => setManualTitle(e.target.value)} maxLength={120} autoFocus required />
        <div className="flex justify-between gap-2">
          <Button variant="ghost" onClick={() => setManual(false)}>
            Voltar para a busca
          </Button>
          <Button type="submit" variant="primary" disabled={!manualTitle.trim()}>
            Continuar
          </Button>
        </div>
      </form>
    );
  }

  const term2 = debounced.trim();
  return (
    <div className="flex flex-col gap-4">
      <Field
        label="Buscar jogo"
        type="search"
        placeholder="Ex.: Outer Wilds"
        value={term}
        onChange={(e) => setTerm(e.target.value)}
        autoFocus
        aria-controls={listId}
        hint={term.trim().length > 0 && term.trim().length < 2 ? 'Digite pelo menos 2 letras.' : undefined}
      />
      <div id={listId} aria-live="polite" className="min-h-24">
        {search.isFetching && !search.data && (
          <p className="flex items-center gap-2 text-muted">
            <Spinner /> Buscando…
          </p>
        )}
        {search.isError && <FormError message={`${errorMessage(search.error)} Você ainda pode cadastrar o jogo à mão.`} />}
        {search.data && term2.length >= 2 && search.data.length === 0 && (
          <p className="text-muted">Nenhum jogo com esse nome no catálogo.</p>
        )}
        {search.data && search.data.length > 0 && (
          <ul className={cx('flex flex-col gap-1', search.isFetching && 'opacity-60')}>
            {search.data.map((game) => (
              <li key={game.igdbId}>
                <button
                  type="button"
                  onClick={() => onPick({ kind: 'catalog', game })}
                  className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-surface-2"
                >
                  <span className="w-10 shrink-0 overflow-hidden rounded">
                    <CoverArt
                      title={game.title}
                      url={game.coverImageId ? igdbCoverUrl(game.coverImageId, 'cover_small_2x') : null}
                    />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{game.title}</span>
                    {game.releaseYear && <span className="text-sm text-muted">{game.releaseYear}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="border-t border-line pt-4">
        <Button variant="ghost" onClick={() => setManual(true)}>
          Não achei meu jogo
        </Button>
      </div>
    </div>
  );
}

// ---------- Passo 2: a capa ----------

function CropView({ file, onDone, onCancel }: { file: File; onDone: (file: File) => void; onCancel: () => void }) {
  const src = useObjectUrl(file);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const area = useRef<PixelArea | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-4">
      <div className="relative h-[min(60vh,28rem)] overflow-hidden rounded-lg bg-ink">
        {src && (
          <Cropper
            image={src}
            crop={crop}
            zoom={zoom}
            aspect={2 / 3}
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onCropComplete={(_, pixels) => (area.current = pixels)}
          />
        )}
      </div>
      <label className="flex items-center gap-3 text-sm">
        Zoom
        <input
          type="range"
          min={1}
          max={3}
          step={0.05}
          value={zoom}
          onChange={(e) => setZoom(Number(e.target.value))}
          className="flex-1 accent-[#ff8a3d]"
        />
      </label>
      <FormError message={error} />
      <div className="flex justify-end gap-2">
        <Button onClick={onCancel}>Cancelar</Button>
        <Button
          variant="primary"
          busy={busy}
          onClick={async () => {
            if (!src || !area.current) return setError('A imagem ainda está carregando. Tente de novo em um instante.');
            setBusy(true);
            setError(null);
            try {
              onDone(await cropToFile(src, area.current));
            } catch (e) {
              setError(errorMessage(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          Usar esta capa
        </Button>
      </div>
    </div>
  );
}

function CoverTile({
  selected,
  onSelect,
  label,
  children,
}: {
  selected: boolean;
  onSelect: () => void;
  label: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cx(
        'flex flex-col gap-1.5 rounded-lg p-1.5 text-left text-xs text-muted',
        selected ? 'bg-surface-2 ring-2 ring-sunset-from' : 'hover:bg-surface-2',
      )}
    >
      <span className="block overflow-hidden rounded-md">{children}</span>
      {label}
    </button>
  );
}

export function CoverPicker({
  game,
  value,
  onChange,
  currentUrl,
  onCroppingChange,
}: {
  game: { igdbId?: number; title: string };
  value: CoverChoice;
  onChange: (value: CoverChoice) => void;
  /** Capa atual, ao trocar a capa de uma recomendação existente. */
  currentUrl?: string | null;
  onCroppingChange?: (cropping: boolean) => void;
}) {
  const options = useCoverOptions(game.igdbId !== undefined ? { igdbId: game.igdbId } : { title: game.title });
  const [cropping, setCroppingFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadPreview = useObjectUrl(value.kind === 'upload' ? value.file : null);
  const setCropping = (file: File | null) => {
    setCroppingFile(file);
    onCroppingChange?.(file !== null);
  };

  if (cropping) {
    return (
      <CropView
        file={cropping}
        onCancel={() => setCropping(null)}
        onDone={(file) => {
          setCropping(null);
          onChange({ kind: 'upload', file });
        }}
      />
    );
  }

  const list = options.data?.options ?? [];
  const isSelected = (o: CoverOption) => value.kind === 'external' && value.cover.source === o.source && value.cover.ref === o.ref;
  const defaultLabel = currentUrl !== undefined ? 'Manter a atual' : game.igdbId !== undefined ? 'Automática' : 'Sem capa';

  return (
    <div className="flex flex-col gap-3">
      <div role="radiogroup" aria-label="Capa" className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        <CoverTile selected={value.kind === 'default'} onSelect={() => onChange({ kind: 'default' })} label={defaultLabel}>
          {currentUrl !== undefined ? (
            <CoverArt title={game.title} url={currentUrl} />
          ) : list[0] && game.igdbId !== undefined ? (
            <CoverArt title={game.title} url={list[0].url} />
          ) : (
            <span className="block aspect-[2/3]">
              <GeneratedCover title={game.title} />
            </span>
          )}
        </CoverTile>
        {list.map((o) => (
          <CoverTile
            key={`${o.source}:${o.ref}`}
            selected={isSelected(o)}
            onSelect={() => onChange({ kind: 'external', cover: { source: o.source, ref: o.ref } })}
            label={sourceName[o.source]}
          >
            <CoverArt title={game.title} url={o.url} />
          </CoverTile>
        ))}
        <CoverTile
          selected={value.kind === 'upload'}
          onSelect={() => fileInput.current?.click()}
          label={value.kind === 'upload' ? 'Sua imagem' : 'Enviar imagem'}
        >
          {uploadPreview ? (
            <img src={uploadPreview} alt="Prévia da sua imagem" className="aspect-[2/3] w-full object-cover" />
          ) : (
            <span className="grid aspect-[2/3] place-items-center border border-dashed border-line text-2xl text-muted">+</span>
          )}
        </CoverTile>
      </div>
      {options.isLoading && (
        <p className="flex items-center gap-2 text-sm text-muted">
          <Spinner /> Procurando capas…
        </p>
      )}
      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          const problem = checkSourceFile(file);
          setFileError(problem);
          if (!problem) setCropping(file);
        }}
      />
      <FormError message={fileError} />
      <p className="text-sm text-muted">Imagens enviadas passam por uma moderação automática antes de aparecer.</p>
    </div>
  );
}

// ---------- O diálogo ----------

export type RecommendMode =
  | { kind: 'create'; panelId: string }
  | { kind: 'change-game'; rec: Rec }
  | { kind: 'change-cover'; rec: Rec };

const gameRef = (chosen: Chosen): GameRefInput =>
  chosen.kind === 'catalog' ? { kind: 'catalog', igdbId: chosen.game.igdbId } : { kind: 'manual', title: chosen.title };

export function RecommendDialog({ mode, onClose }: { mode: RecommendMode; onClose: () => void }) {
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [cover, setCover] = useState<CoverChoice>({ kind: 'default' });
  const [cropping, setCropping] = useState(false);
  const create = useCreateRecommendation(mode.kind === 'create' ? mode.panelId : '');
  const update = useUpdateRecommendation(mode.kind === 'create' ? '' : mode.rec.id);
  const mutation = mode.kind === 'create' ? create : update;

  const coverOnly = mode.kind === 'change-cover';
  const gameForCovers =
    chosen?.kind === 'catalog'
      ? { igdbId: chosen.game.igdbId, title: chosen.game.title }
      : chosen?.kind === 'manual'
        ? { title: chosen.title }
        : coverOnly
          ? mode.rec.game.igdbId !== null
            ? { igdbId: mode.rec.game.igdbId, title: mode.rec.game.title }
            : { title: mode.rec.game.title }
          : null;

  const title = mode.kind === 'create' ? 'Recomendar um jogo' : coverOnly ? 'Trocar a capa' : 'Trocar o jogo';

  const submit = async () => {
    try {
      if (mode.kind === 'create') {
        await create.mutateAsync({ game: gameRef(chosen!), cover });
        toast('Recomendação feita');
      } else {
        if (coverOnly && cover.kind === 'default') return onClose();
        await update.mutateAsync({ game: chosen ? gameRef(chosen) : undefined, cover });
        toast(coverOnly ? 'Capa trocada' : 'Jogo trocado');
      }
      onClose();
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'COVER_FAILED_AFTER_CREATE') {
        toastError(errorMessage(error));
        onClose();
      }
    }
  };

  return (
    <Dialog open onClose={onClose} title={title} size="lg">
      {!gameForCovers ? (
        <GamePicker
          onPick={(c) => {
            setChosen(c);
            setCover({ kind: 'default' });
          }}
        />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-lg font-semibold">{gameForCovers.title}</p>
            {!coverOnly && (
              <button type="button" onClick={() => setChosen(null)} className="text-sm text-muted underline hover:text-text">
                Escolher outro jogo
              </button>
            )}
          </div>
          <CoverPicker
            game={gameForCovers}
            value={cover}
            onChange={setCover}
            currentUrl={coverOnly ? (mode.rec.cover?.url ?? null) : undefined}
            onCroppingChange={setCropping}
          />
          {!cropping && (
            <>
              <FormError message={mutation.isError ? errorMessage(mutation.error) : null} />
              <div className="flex justify-end gap-2 border-t border-line pt-4">
                <Button onClick={onClose}>Cancelar</Button>
                <Button variant="primary" busy={mutation.isPending} onClick={submit}>
                  {mode.kind === 'create' ? 'Recomendar' : 'Salvar'}
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </Dialog>
  );
}
