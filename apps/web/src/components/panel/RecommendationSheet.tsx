import { useState, type FormEvent } from 'react';
import { gameStatuses, type GameStatus } from '@12for12/shared';
import { errorMessage } from '../../lib/api.ts';
import { formatDate, formatDateTime, formatHours, parseHours, statusLabel } from '../../lib/format.ts';
import { canEditContent, canEditProgress, contentLockReason, isMember, isOwner } from '../../lib/permissions.ts';
import {
  useCommentMutations,
  useComments,
  usePlatforms,
  useRemoveRecommendation,
  useUpdateProgress,
  type Me,
  type PanelData,
  type Rec,
} from '../../lib/queries.ts';
import { toast } from '../../stores/toast.ts';
import { CoverArt, RatingInput, Stars, StatusChip } from '../game.tsx';
import { Button, ConfirmButton, Dialog, Field, FormError, Segmented, Spinner, TextArea } from '../ui.tsx';

// ---------- Progresso do dono ----------

function ProgressForm({ rec }: { rec: Rec }) {
  const platforms = usePlatforms();
  const save = useUpdateProgress(rec.id);
  const [status, setStatus] = useState<GameStatus>(rec.status);
  const [rating, setRating] = useState<number | null>(rec.rating);
  const [review, setReview] = useState(rec.review ?? '');
  const [hours, setHours] = useState(rec.minutesPlayed !== null ? String(rec.minutesPlayed / 60).replace('.', ',') : '');
  const [platformId, setPlatformId] = useState<number | null>(rec.platform?.id ?? null);
  const [hoursError, setHoursError] = useState<string | null>(null);
  const started = status !== 'not_started';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const minutesPlayed = parseHours(hours);
    if (minutesPlayed === undefined) {
      setHoursError('Use só números, como 12 ou 12,5.');
      return;
    }
    setHoursError(null);
    save.mutate(
      {
        status,
        rating: started ? rating : null,
        review: started ? review.trim() || null : null,
        minutesPlayed,
        platformId,
      },
      { onSuccess: () => toast('Progresso salvo') },
    );
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5 rounded-xl border border-line bg-ink/40 p-4">
      <h3 className="text-lg font-semibold">Seu progresso</h3>
      <Segmented
        label="Status"
        value={status}
        options={gameStatuses.map((s) => ({ value: s, label: statusLabel[s] }))}
        onChange={(s) => {
          setStatus(s);
          if (s === 'not_started') setRating(null);
        }}
      />
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Nota</span>
        <RatingInput label="Nota" value={started ? rating : null} onChange={setRating} disabled={!started} />
        {!started && <p className="text-sm text-muted">A nota e a resenha liberam quando você começa a jogar.</p>}
      </div>
      <TextArea
        label="Resenha"
        value={review}
        onChange={(e) => setReview(e.target.value)}
        disabled={!started}
        maxLength={5000}
        placeholder={started ? 'O que achou do jogo?' : undefined}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Horas jogadas"
          inputMode="decimal"
          placeholder="Ex.: 12,5"
          value={hours}
          onChange={(e) => setHours(e.target.value)}
          error={hoursError}
        />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="platform" className="text-sm font-medium">
            Plataforma
          </label>
          <select
            id="platform"
            value={platformId ?? ''}
            onChange={(e) => setPlatformId(e.target.value ? Number(e.target.value) : null)}
            className="rounded-lg border border-line bg-ink px-3 py-2.5 text-text focus:border-sunset-from focus:outline-none"
          >
            <option value="">Não informada</option>
            {platforms.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <FormError message={save.isError ? errorMessage(save.error) : null} />
      <div>
        <Button type="submit" variant="primary" busy={save.isPending}>
          Salvar progresso
        </Button>
      </div>
    </form>
  );
}

// ---------- Conversa ----------

function CommentItem({
  comment,
  me,
  canModerate,
  recId,
}: {
  comment: NonNullable<ReturnType<typeof useComments>['data']>[number];
  me: Me | null;
  canModerate: boolean;
  recId: string;
}) {
  const { edit, remove } = useCommentMutations(recId);
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(comment.body);
  const mine = me && comment.author?.id === me.id;

  return (
    <li className="flex flex-col gap-1.5 border-b border-line py-3 last:border-0">
      <p className="text-sm">
        <span className="font-semibold">{comment.author ? `@${comment.author.handle}` : 'Usuário removido'}</span>{' '}
        <span className="text-muted">
          {formatDateTime(comment.createdAt)}
          {comment.editedAt && ', editado'}
        </span>
      </p>
      {editing ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            edit.mutate({ id: comment.id, body }, { onSuccess: () => setEditing(false) });
          }}
        >
          <TextArea label="Editar comentário" value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} />
          <FormError message={edit.isError ? errorMessage(edit.error) : null} />
          <div className="flex gap-2">
            <Button type="submit" size="sm" variant="primary" busy={edit.isPending} disabled={!body.trim()}>
              Salvar
            </Button>
            <Button size="sm" onClick={() => setEditing(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      ) : (
        <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{comment.body}</p>
      )}
      {!editing && (mine || canModerate) && (
        <div className="flex gap-1">
          {mine && (
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
              Editar
            </Button>
          )}
          <ConfirmButton size="sm" confirmLabel="Confirmar exclusão" busy={remove.isPending} onConfirm={() => remove.mutate(comment.id)}>
            Apagar
          </ConfirmButton>
        </div>
      )}
    </li>
  );
}

function Comments({ panel, rec, me }: { panel: PanelData; rec: Rec; me: Me | null }) {
  const comments = useComments(rec.id, true);
  const { create } = useCommentMutations(rec.id);
  const [body, setBody] = useState('');

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!body.trim() || create.isPending) return;
    create.mutate(body.trim(), { onSuccess: () => setBody('') });
  };

  return (
    <section aria-labelledby="conversa" className="flex flex-col gap-3">
      <h3 id="conversa" className="text-lg font-semibold">
        Conversa
      </h3>
      {comments.isLoading && <Spinner />}
      {comments.data && comments.data.length === 0 && (
        <p className="text-muted">Ninguém comentou ainda. Conte por que esse jogo merece a vaga.</p>
      )}
      {comments.data && comments.data.length > 0 && (
        <ul>
          {comments.data.map((c) => (
            <CommentItem key={c.id} comment={c} me={me} canModerate={isOwner(panel)} recId={rec.id} />
          ))}
        </ul>
      )}
      <form onSubmit={submit} className="flex flex-col gap-2">
        <TextArea
          label="Comentar"
          placeholder="Escreva um comentário"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit();
          }}
          maxLength={2000}
        />
        <FormError message={create.isError ? errorMessage(create.error) : null} />
        <div>
          <Button type="submit" variant="primary" busy={create.isPending} disabled={!body.trim()}>
            Comentar
          </Button>
        </div>
      </form>
    </section>
  );
}

// ---------- O painel lateral ----------

export function RecommendationSheet({
  panel,
  rec,
  me,
  onClose,
  onChangeGame,
  onChangeCover,
}: {
  panel: PanelData;
  rec: Rec;
  me: Me | null;
  onClose: () => void;
  onChangeGame: () => void;
  onChangeCover: () => void;
}) {
  const remove = useRemoveRecommendation(rec.id);
  const editable = canEditContent(panel, rec, me);
  const lockReason = contentLockReason(panel, rec, me);
  const owner = isOwner(panel);
  const hours = formatHours(rec.minutesPlayed);
  const facts = [
    rec.game.releaseYear ? String(rec.game.releaseYear) : null,
    rec.platform?.name ?? null,
    hours ? `${hours} jogadas` : null,
    rec.startedAt ? `começou em ${formatDate(rec.startedAt)}` : null,
    rec.finishedAt ? `${rec.status === 'dropped' ? 'largou' : 'terminou'} em ${formatDate(rec.finishedAt)}` : null,
  ].filter(Boolean);

  return (
    <Dialog
      open
      onClose={onClose}
      placement="side"
      title={rec.game.title}
      description={rec.author ? `Indicado por @${rec.author.handle}` : 'Indicado por um usuário removido'}
    >
      <div className="flex flex-col gap-7">
        <div className="flex gap-4">
          <div className="w-32 shrink-0 overflow-hidden rounded-md border border-line sm:w-40">
            <CoverArt title={rec.game.title} url={rec.cover?.url} />
          </div>
          <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
            <StatusChip status={rec.status} className="bg-surface-2" />
            {rec.rating !== null && <Stars rating={rec.rating} className="text-xl" />}
            {facts.length > 0 && <p className="text-sm text-muted">{facts.join(', ')}</p>}
            {rec.game.source === 'manual' && <p className="text-sm text-muted">Cadastrado à mão, fora do catálogo.</p>}
            {rec.ownerEdited && <p className="text-sm text-muted">O dono do painel editou esta recomendação.</p>}
          </div>
        </div>

        {canEditProgress(panel) ? (
          <ProgressForm key={rec.id} rec={rec} />
        ) : (
          <>
            {owner && panel.status === 'collecting' && (
              <p className="rounded-xl border border-line bg-ink/40 p-4 text-muted">
                Para registrar status, nota e horas, mude a fase do painel para Em andamento.
              </p>
            )}
            {rec.review && (
              <figure className="border-l-2 border-sunset-from pl-4">
                <blockquote className="whitespace-pre-wrap text-[15px] leading-relaxed">{rec.review}</blockquote>
                <figcaption className="mt-2 text-sm text-muted">Resenha de @{panel.owner.handle}</figcaption>
              </figure>
            )}
          </>
        )}

        {(editable || lockReason) && (
          <section aria-label="Ações da recomendação" className="flex flex-col gap-2">
            {editable && (
              <div className="flex flex-wrap gap-2">
                <Button onClick={onChangeGame}>Trocar jogo</Button>
                <Button onClick={onChangeCover}>Trocar capa</Button>
                <ConfirmButton
                  confirmLabel="Confirmar remoção"
                  busy={remove.isPending}
                  onConfirm={() =>
                    remove.mutate(undefined, {
                      onSuccess: () => {
                        toast('Recomendação removida');
                        onClose();
                      },
                    })
                  }
                >
                  Remover recomendação
                </ConfirmButton>
              </div>
            )}
            {lockReason && <p className="text-sm text-muted">{lockReason}</p>}
            <FormError message={remove.isError ? errorMessage(remove.error) : null} />
          </section>
        )}

        {isMember(panel) ? (
          <Comments panel={panel} rec={rec} me={me} />
        ) : (
          <p className="text-sm text-muted">A conversa sobre os jogos aparece só para quem participa do painel.</p>
        )}
      </div>
    </Dialog>
  );
}
