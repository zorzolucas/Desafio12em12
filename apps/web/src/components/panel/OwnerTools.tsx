import { useState } from 'react';
import { panelStatuses, type PanelStatus } from '@12for12/shared';
import { errorMessage } from '../../lib/api.ts';
import { formatDate, phaseHint, phaseLabel } from '../../lib/format.ts';
import {
  useBanMember,
  useDeletePanel,
  useMembers,
  useRotateInviteCode,
  useUpdatePanel,
  type PanelData,
} from '../../lib/queries.ts';
import { toast } from '../../stores/toast.ts';
import { Button, ConfirmButton, Dialog, Field, FormError, Segmented, Spinner } from '../ui.tsx';

export const inviteLink = (code: string) => `${window.location.origin}/p/${code}`;

export async function copyInviteLink(code: string) {
  try {
    await navigator.clipboard.writeText(inviteLink(code));
    toast('Link copiado. Mande para os amigos.');
  } catch {
    window.prompt('Copie o link do painel:', inviteLink(code));
  }
}

function MembersDialog({ panel, onClose }: { panel: PanelData; onClose: () => void }) {
  const members = useMembers(panel.id, true);
  const ban = useBanMember(panel.id);
  return (
    <Dialog
      open
      onClose={onClose}
      title="Participantes"
      description="Banir tira a recomendação e os comentários da pessoa, e ela não volta nem com um link novo."
    >
      {members.isLoading && <Spinner />}
      {members.data && members.data.length === 0 && (
        <p className="text-muted">Ninguém entrou ainda. Copie o link e mande para os amigos.</p>
      )}
      <ul className="flex flex-col">
        {members.data?.map((m) => (
          <li key={m.userId} className="flex items-center justify-between gap-3 border-b border-line py-3 last:border-0">
            <div>
              <p className="font-medium">@{m.handle}</p>
              <p className="text-sm text-muted">
                {m.bannedAt ? `Banido em ${formatDate(m.bannedAt)}` : `Entrou em ${formatDate(m.joinedAt)}`}
              </p>
            </div>
            {!m.bannedAt && (
              <ConfirmButton
                size="sm"
                confirmLabel={`Banir @${m.handle}`}
                busy={ban.isPending && ban.variables === m.userId}
                onConfirm={() => ban.mutate(m.userId, { onSuccess: () => toast(`@${m.handle} foi banido`) })}
              >
                Banir
              </ConfirmButton>
            )}
          </li>
        ))}
      </ul>
      <FormError message={ban.isError ? errorMessage(ban.error) : null} />
    </Dialog>
  );
}

function RotateLinkDialog({ panel, onClose, onRotated }: { panel: PanelData; onClose: () => void; onRotated: () => void }) {
  const rotate = useRotateInviteCode(panel.id);
  return (
    <Dialog open onClose={onClose} title="Gerar um link novo">
      <div className="flex flex-col gap-4">
        <p>
          O link atual para de funcionar para quem ainda não entrou. Quem já participa continua no painel. Use quando o
          link vazou para quem não devia.
        </p>
        <FormError message={rotate.isError ? errorMessage(rotate.error) : null} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancelar</Button>
          <Button
            variant="primary"
            busy={rotate.isPending}
            onClick={() =>
              rotate.mutate(undefined, {
                onSuccess: async ({ inviteCode }) => {
                  await copyInviteLink(inviteCode);
                  onRotated();
                  onClose();
                },
              })
            }
          >
            Gerar e copiar link novo
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function RenameDialog({ panel, onClose }: { panel: PanelData; onClose: () => void }) {
  const update = useUpdatePanel(panel.id);
  const [title, setTitle] = useState(panel.title);
  return (
    <Dialog open onClose={onClose} title="Renomear painel">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          update.mutate({ title: title.trim() }, { onSuccess: onClose });
        }}
      >
        <Field label="Nome do painel" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} required autoFocus />
        <FormError message={update.isError ? errorMessage(update.error) : null} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="primary" busy={update.isPending} disabled={!title.trim()}>
            Salvar nome
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function DeletePanelDialog({ panel, onClose, onDeleted }: { panel: PanelData; onClose: () => void; onDeleted: () => void }) {
  const remove = useDeletePanel(panel.id);
  const [typed, setTyped] = useState('');
  return (
    <Dialog open onClose={onClose} title="Apagar painel">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          remove.mutate(typed, { onSuccess: onDeleted });
        }}
      >
        <p>
          Isso apaga o painel, as {panel.recommendations.length} recomendações, as capas enviadas e toda a conversa. Não tem
          como desfazer.
        </p>
        <Field
          label={`Digite "${panel.title}" para confirmar`}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
        />
        <FormError message={remove.isError ? errorMessage(remove.error) : null} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="danger" busy={remove.isPending} disabled={typed.trim() !== panel.title}>
            Apagar painel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

type OpenDialog = 'members' | 'rotate' | 'rename' | 'delete' | null;

export function OwnerTools({
  panel,
  onReorder,
  onRotated,
  onDeleted,
}: {
  panel: PanelData;
  onReorder: () => void;
  onRotated: () => void;
  onDeleted: () => void;
}) {
  const update = useUpdatePanel(panel.id);
  const [open, setOpen] = useState<OpenDialog>(null);
  const close = () => setOpen(null);

  return (
    <section aria-label="Ferramentas do dono" className="flex flex-col gap-5 rounded-xl border border-line bg-surface p-5">
      <div className="flex flex-col gap-2">
        <Segmented<PanelStatus>
          label="Fase do desafio"
          value={panel.status}
          options={panelStatuses.map((s) => ({ value: s, label: phaseLabel[s] }))}
          disabled={update.isPending}
          onChange={(status) => update.mutate({ status })}
        />
        <p className="text-sm text-muted">{phaseHint[panel.status]}</p>
        <FormError message={update.isError ? errorMessage(update.error) : null} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setOpen('members')}>Participantes</Button>
        {panel.recommendations.length > 1 && <Button onClick={onReorder}>Reordenar capas</Button>}
        <Button onClick={() => setOpen('rename')}>Renomear</Button>
        <Button onClick={() => setOpen('rotate')}>Gerar link novo</Button>
        <Button variant="danger" onClick={() => setOpen('delete')}>
          Apagar painel
        </Button>
      </div>
      {open === 'members' && <MembersDialog panel={panel} onClose={close} />}
      {open === 'rotate' && <RotateLinkDialog panel={panel} onClose={close} onRotated={onRotated} />}
      {open === 'rename' && <RenameDialog panel={panel} onClose={close} />}
      {open === 'delete' && <DeletePanelDialog panel={panel} onClose={close} onDeleted={onDeleted} />}
    </section>
  );
}
