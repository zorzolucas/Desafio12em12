import { Suspense, lazy, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { errorMessage } from '../../lib/api.ts';
import { authClient } from '../../lib/auth.ts';
import { canRecommend, isOwner } from '../../lib/permissions.ts';
import { useReorder, type Me, type PanelData, type Rec } from '../../lib/queries.ts';
import { toast, toastError } from '../../stores/toast.ts';
import { Button, Notice, Spinner, buttonClass } from '../ui.tsx';
import { Board } from './Board.tsx';
import { OwnerTools, copyInviteLink } from './OwnerTools.tsx';
import type { RecommendMode } from './RecommendDialog.tsx';
import { RecommendationSheet } from './RecommendationSheet.tsx';

// Recorte de imagem e arrastar-e-soltar só carregam quando alguém usa.
const RecommendDialog = lazy(() => import('./RecommendDialog.tsx').then((m) => ({ default: m.RecommendDialog })));
const ReorderBoard = lazy(() => import('./Reorder.tsx').then((m) => ({ default: m.ReorderBoard })));

function VisitorNotice({ panel, me, backTo }: { panel: PanelData; me: Me | null; backTo: string }) {
  const [sent, setSent] = useState(false);
  if (panel.viewer.role !== 'visitor') return null;
  if (!me) {
    return (
      <Notice
        action={
          <div className="flex gap-2">
            <Link to="/entrar" search={{ voltar: backTo }} className={buttonClass('secondary', 'sm')}>
              Entrar
            </Link>
            <Link to="/cadastro" search={{ voltar: backTo }} className={buttonClass('primary', 'sm')}>
              Criar conta
            </Link>
          </div>
        }
      >
        Entre ou crie uma conta para recomendar um jogo para @{panel.owner.handle}.
      </Notice>
    );
  }
  if (!me.emailVerified) {
    return (
      <Notice
        action={
          <Button
            size="sm"
            disabled={sent}
            onClick={async () => {
              const { error } = await authClient.sendVerificationEmail({ email: me.email, callbackURL: backTo });
              if (error) toastError(error.message ?? 'Não consegui reenviar o e-mail.');
              else setSent(true);
            }}
          >
            {sent ? 'E-mail reenviado' : 'Reenviar e-mail'}
          </Button>
        }
      >
        Confirme seu e-mail para participar deste painel. O link está na sua caixa de entrada.
      </Notice>
    );
  }
  return <Notice>Você não pode participar deste painel.</Notice>;
}

export function PanelScreen({
  panel,
  me,
  backTo,
  selectedRecId,
  onSelect,
  onRotated,
  onDeleted,
}: {
  panel: PanelData;
  me: Me | null;
  /** Endereço para voltar depois de entrar ou criar conta. */
  backTo: string;
  selectedRecId: string | undefined;
  onSelect: (recId: string | undefined) => void;
  onRotated: () => void;
  onDeleted: () => void;
}) {
  const [recommending, setRecommending] = useState<RecommendMode | null>(null);
  const [reordering, setReordering] = useState(false);
  const reorder = useReorder(panel.id);
  const owner = isOwner(panel);
  const selected = panel.recommendations.find((r) => r.id === selectedRecId);
  const allowed = canRecommend(panel, me);
  const mine = me ? panel.recommendations.find((r) => r.author?.id === me.id) : undefined;

  const openRec = (rec: Rec) => onSelect(rec.id);

  return (
    <div className="flex flex-col gap-6">
      <VisitorNotice panel={panel} me={me} backTo={backTo} />
      {panel.viewer.role === 'participant' && !mine && panel.status === 'finished' && (
        <Notice>Este desafio foi encerrado e não recebe mais recomendações.</Notice>
      )}
      {panel.viewer.role === 'participant' && !mine && panel.slotsLeft === 0 && panel.status !== 'finished' && (
        <Notice>As 12 vagas já foram preenchidas.</Notice>
      )}

      {reordering ? (
        <Suspense fallback={<Spinner />}>
        <ReorderBoard
          recommendations={panel.recommendations}
          saving={reorder.isPending}
          onCancel={() => setReordering(false)}
          onSave={(ids) =>
            reorder.mutate(ids, {
              onSuccess: () => {
                setReordering(false);
                toast('Ordem salva');
              },
              onError: (e) => toastError(errorMessage(e)),
            })
          }
        />
        </Suspense>
      ) : (
        <Board
          panel={panel}
          canRecommend={allowed}
          onSelect={openRec}
          onRecommend={() => setRecommending({ kind: 'create', panelId: panel.id })}
          bandActions={
            owner && panel.inviteCode ? (
              <button
                type="button"
                onClick={() => copyInviteLink(panel.inviteCode!)}
                className="rounded-lg bg-ink px-4 py-2.5 text-[15px] font-semibold text-text hover:bg-surface"
              >
                Copiar link do painel
              </button>
            ) : allowed ? (
              <button
                type="button"
                onClick={() => setRecommending({ kind: 'create', panelId: panel.id })}
                className="rounded-lg bg-ink px-4 py-2.5 text-[15px] font-semibold text-text hover:bg-surface"
              >
                Recomendar um jogo
              </button>
            ) : mine ? (
              <button
                type="button"
                onClick={() => openRec(mine)}
                className="rounded-lg bg-ink/15 px-4 py-2.5 text-[15px] font-semibold text-ink hover:bg-ink/25"
              >
                Ver minha recomendação
              </button>
            ) : undefined
          }
        />
      )}

      {owner && !reordering && (
        <OwnerTools panel={panel} onReorder={() => setReordering(true)} onRotated={onRotated} onDeleted={onDeleted} />
      )}

      {selected && !recommending && (
        <RecommendationSheet
          panel={panel}
          rec={selected}
          me={me}
          onClose={() => onSelect(undefined)}
          onChangeGame={() => setRecommending({ kind: 'change-game', rec: selected })}
          onChangeCover={() => setRecommending({ kind: 'change-cover', rec: selected })}
        />
      )}
      {recommending && (
        <Suspense fallback={null}>
          <RecommendDialog mode={recommending} onClose={() => setRecommending(null)} />
        </Suspense>
      )}
    </div>
  );
}
