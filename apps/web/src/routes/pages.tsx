import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { MAX_RECOMMENDATIONS } from '@12for12/shared';
import { ApiError, errorMessage } from '../lib/api.ts';
import { authClient, authErrorMessage } from '../lib/auth.ts';
import { phaseLabel } from '../lib/format.ts';
import { useCreatePanel, useMe, useMyPanels, useUpdateHandle, type Me } from '../lib/queries.ts';
import { toast } from '../stores/toast.ts';
import { GeneratedCover } from '../components/game.tsx';
import { Button, Dialog, Field, FormError, Spinner, buttonClass } from '../components/ui.tsx';

// ---------- Início: visitante ----------

const exampleTitles = ['Outer Wilds', 'Hades', 'Disco Elysium', 'Celeste', 'Okami', 'Hollow Knight', 'Persona 5', 'Tunic'];

/** O formato do desafio, desenhado com as próprias peças do produto. */
function MiniBoard() {
  const top = exampleTitles.slice(0, 4);
  const bottom = exampleTitles.slice(4, 8);
  const slot = (title: string | null, i: number) => (
    <div key={i} className="aspect-[2/3] overflow-hidden rounded-[4px] border border-line">
      {title ? <GeneratedCover title={title} /> : <div className="size-full bg-surface/50" />}
    </div>
  );
  return (
    <div aria-hidden className="grid grid-cols-6 gap-2 sm:gap-3">
      {[...top, null, null].map(slot)}
      <div className="bg-sunset col-span-full rounded-md px-4 py-3 text-ink">
        <p className="text-2xl font-extrabold tracking-tight sm:text-3xl" style={{ fontVariationSettings: '"wdth" 80' }}>
          Desafio 2027
        </p>
        <p className="text-sm font-medium">Painel de @voce, 8 de 12 jogos</p>
      </div>
      {[...bottom, null, null].map((t, i) => slot(t, i + 6))}
    </div>
  );
}

function Landing() {
  return (
    <div className="grid items-center gap-12 py-10 lg:grid-cols-[1fr_1.1fr] lg:py-16">
      <div className="flex flex-col gap-6">
        <h1
          className="text-[clamp(2.75rem,7vw,5.5rem)] font-extrabold leading-[0.92] tracking-tight"
          style={{ fontVariationSettings: '"wdth" 78' }}
        >
          Doze amigos, doze jogos, um ano.
        </h1>
        <p className="max-w-[34rem] text-lg text-muted">
          Crie um painel e mande o link. Cada amigo escolhe um jogo para você jogar, e você registra o que zerou, o que
          largou e o que achou de cada um.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link to="/cadastro" search={{ voltar: undefined }} className={buttonClass('primary')}>
            Criar conta
          </Link>
          <Link to="/entrar" search={{ voltar: undefined }} className={buttonClass('secondary')}>
            Entrar
          </Link>
        </div>
      </div>
      <MiniBoard />
    </div>
  );
}

// ---------- Início: seus painéis ----------

function CreatePanelDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const create = useCreatePanel();
  const [title, setTitle] = useState(`Desafio ${new Date().getFullYear() + (new Date().getMonth() >= 10 ? 1 : 0)}`);
  return (
    <Dialog open onClose={onClose} title="Criar painel" description="Depois é só copiar o link e mandar para os amigos.">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate(title.trim(), {
            onSuccess: (panel) => navigate({ to: '/paineis/$id', params: { id: panel.id }, search: { jogo: undefined } }),
          });
        }}
      >
        <Field label="Nome do painel" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} required autoFocus />
        <FormError message={create.isError ? errorMessage(create.error) : null} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="primary" busy={create.isPending} disabled={!title.trim()}>
            Criar painel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function MyPanels({ me }: { me: Me }) {
  const panels = useMyPanels(true);
  const [creating, setCreating] = useState(false);

  return (
    <div className="flex flex-col gap-6 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-4xl font-bold tracking-tight">Seus painéis</h1>
        <Button
          variant="primary"
          onClick={() => setCreating(true)}
          disabled={!me.emailVerified}
          title={me.emailVerified ? undefined : 'Confirme seu e-mail para criar painéis'}
        >
          Criar painel
        </Button>
      </div>
      {panels.isLoading && <Spinner />}
      {panels.isError && <FormError message={errorMessage(panels.error)} />}
      {panels.data && panels.data.length === 0 && (
        <div className="rounded-2xl border border-dashed border-line p-8 text-center">
          <p className="text-lg">Você ainda não tem painéis.</p>
          <p className="mt-1 text-muted">
            Crie o seu e mande o link, ou abra o link que um amigo te mandou para recomendar um jogo para ele.
          </p>
        </div>
      )}
      {panels.data && panels.data.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2">
          {panels.data.map((p) => (
            <li key={p.id}>
              <Link
                to="/paineis/$id"
                params={{ id: p.id }}
                search={{ jogo: undefined }}
                className="flex h-full flex-col gap-3 rounded-xl border border-line bg-surface p-5 transition-colors hover:border-sunset-from"
              >
                <span className="text-xl font-semibold">{p.title}</span>
                <span className="text-muted">
                  {p.role === 'owner' ? 'Seu painel' : `Painel de @${p.owner.handle}`}, {phaseLabel[p.status].toLowerCase()}
                </span>
                <span
                  className="flex gap-1"
                  role="img"
                  aria-label={`${p.recommendationCount} de ${MAX_RECOMMENDATIONS} jogos`}
                >
                  {Array.from({ length: MAX_RECOMMENDATIONS }, (_, i) => (
                    <span
                      key={i}
                      className={i < p.recommendationCount ? 'bg-sunset h-2 flex-1 rounded-sm' : 'h-2 flex-1 rounded-sm bg-line'}
                    />
                  ))}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {creating && <CreatePanelDialog onClose={() => setCreating(false)} />}
    </div>
  );
}

export function HomePage() {
  const me = useMe();
  if (me.isLoading) return <Spinner className="mt-10" />;
  return me.data ? <MyPanels me={me.data} /> : <Landing />;
}

// ---------- Conta ----------

function HandleForm({ me }: { me: Me }) {
  const update = useUpdateHandle();
  const [handle, setHandle] = useState(me.handle);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        update.mutate(handle, { onSuccess: () => toast('@nome atualizado') });
      }}
    >
      <Field
        label="@nome"
        value={handle}
        onChange={(e) => setHandle(e.target.value)}
        hint="Aparece nas capas que você recomendou e nos seus comentários."
      />
      <FormError message={update.isError ? errorMessage(update.error) : null} />
      <div>
        <Button type="submit" busy={update.isPending} disabled={handle === me.handle}>
          Salvar @nome
        </Button>
      </div>
    </form>
  );
}

function DeleteAccount({ onDeleted }: { onDeleted: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await authClient.deleteUser({ password });
    setBusy(false);
    if (error) return setError(authErrorMessage(error));
    onDeleted();
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <p className="text-muted">
        Seus painéis são apagados. As recomendações e os comentários que você fez nos painéis dos amigos continuam lá,
        sem o seu nome.
      </p>
      <Field label="Sua senha" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      <FormError message={error} />
      <div>
        <Button type="submit" variant="danger" busy={busy} disabled={!password}>
          Excluir minha conta
        </Button>
      </div>
    </form>
  );
}

export function AccountPage() {
  const me = useMe();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  if (me.isLoading) return <Spinner className="mt-10" />;
  if (!me.data) {
    return (
      <div className="py-10">
        <p className="mb-4">Entre para ver sua conta.</p>
        <Link to="/entrar" search={{ voltar: '/conta' }} className={buttonClass('primary')}>
          Entrar
        </Link>
      </div>
    );
  }

  const leave = async () => {
    queryClient.clear();
    await navigate({ to: '/' });
  };

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-8 py-8">
      <h1 className="text-4xl font-bold tracking-tight">Sua conta</h1>
      <section className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-6">
        <h2 className="text-xl font-semibold">Perfil</h2>
        <p>
          <span className="text-muted">E-mail: </span>
          {me.data.email} {me.data.emailVerified ? '(confirmado)' : '(aguardando confirmação)'}
        </p>
        <HandleForm me={me.data} />
      </section>
      <section className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-6">
        <h2 className="text-xl font-semibold">Sair</h2>
        <div>
          <Button
            onClick={async () => {
              await authClient.signOut();
              await leave();
            }}
          >
            Sair da conta
          </Button>
        </div>
      </section>
      <section className="flex flex-col gap-4 rounded-2xl border border-danger/40 p-6">
        <h2 className="text-xl font-semibold">Excluir conta</h2>
        <DeleteAccount
          onDeleted={async () => {
            toast('Conta excluída');
            await leave();
          }}
        />
      </section>
    </div>
  );
}

// ---------- Estados de carregamento e erro dos painéis ----------

export function BoardSkeleton() {
  return (
    <div aria-busy="true" aria-label="Carregando painel" className="grid grid-cols-3 gap-3 sm:grid-cols-6 sm:gap-4">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="aspect-[2/3] animate-pulse rounded-md bg-surface" />
      ))}
      <div className="col-span-full h-32 animate-pulse rounded-lg bg-surface-2" />
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i + 6} className="aspect-[2/3] animate-pulse rounded-md bg-surface" />
      ))}
    </div>
  );
}

export function PanelError({ error }: { error: unknown }) {
  const expired = error instanceof ApiError && (error.code === 'LINK_EXPIRED' || error.code === 'NOT_FOUND');
  const unauthenticated = error instanceof ApiError && error.status === 401;
  return (
    <div className="mx-auto flex max-w-lg flex-col gap-4 py-16">
      <h1 className="text-3xl font-bold">
        {unauthenticated ? 'Entre para ver este painel' : expired ? 'Esse painel não abriu' : 'Algo deu errado'}
      </h1>
      <p className="text-muted">
        {unauthenticated
          ? 'Este endereço é só para quem participa. Entre com a sua conta.'
          : expired
            ? 'O link pode ter expirado ou o painel foi apagado. Peça um link novo para quem te convidou.'
            : errorMessage(error)}
      </p>
      <div>
        <Link to="/" className={buttonClass('secondary')}>
          Ir para o início
        </Link>
      </div>
    </div>
  );
}

export function NotFoundPage() {
  return (
    <div className="mx-auto flex max-w-lg flex-col gap-4 py-16">
      <h1 className="text-3xl font-bold">Página não encontrada</h1>
      <p className="text-muted">Confira o endereço ou volte para o início.</p>
      <div>
        <Link to="/" className={buttonClass('secondary')}>
          Ir para o início
        </Link>
      </div>
    </div>
  );
}
