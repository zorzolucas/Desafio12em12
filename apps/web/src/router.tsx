import { useState } from 'react';
import {
  Link,
  Outlet,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  useNavigate,
} from '@tanstack/react-router';
import type { QueryClient } from '@tanstack/react-query';
import { authClient } from './lib/auth.ts';
import { useMe, usePanelByCode, usePanelById } from './lib/queries.ts';
import { toast, toastError } from './stores/toast.ts';
import { PanelScreen } from './components/panel/PanelScreen.tsx';
import { Button, Toaster, buttonClass } from './components/ui.tsx';
import { ForgotPasswordPage, ResetPasswordPage, SignInPage, SignUpPage } from './routes/auth-pages.tsx';
import { AccountPage, BoardSkeleton, HomePage, NotFoundPage, PanelError } from './routes/pages.tsx';

const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : undefined);

// ---------- Layout ----------

function VerifyBanner() {
  const me = useMe();
  const [sent, setSent] = useState(false);
  if (!me.data || me.data.emailVerified) return null;
  return (
    <div className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-[15px]">
        <p>Confirme seu e-mail para criar painéis e recomendar jogos. O link foi para {me.data.email}.</p>
        <Button
          size="sm"
          disabled={sent}
          onClick={async () => {
            const { error } = await authClient.sendVerificationEmail({
              email: me.data!.email,
              callbackURL: window.location.pathname,
            });
            if (error) toastError(error.message ?? 'Não consegui reenviar o e-mail.');
            else {
              setSent(true);
              toast('E-mail reenviado');
            }
          }}
        >
          {sent ? 'E-mail reenviado' : 'Reenviar e-mail'}
        </Button>
      </div>
    </div>
  );
}

function Layout() {
  const me = useMe();
  return (
    <>
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50">
        Pular para o conteúdo
      </a>
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <Link to="/" className="flex items-center gap-2.5 rounded-md">
            <img src="/favicon.svg" alt="" className="size-8" />
            <span className="text-xl font-bold tracking-tight" style={{ fontVariationSettings: '"wdth" 85' }}>
              12 em 12
            </span>
          </Link>
          <nav aria-label="Conta" className="flex items-center gap-2">
            {me.data ? (
              <Link to="/conta" className={buttonClass('ghost', 'sm')}>
                @{me.data.handle}
              </Link>
            ) : (
              !me.isLoading && (
                <>
                  <Link to="/entrar" search={{ voltar: undefined }} className={buttonClass('ghost', 'sm')}>
                    Entrar
                  </Link>
                  <Link to="/cadastro" search={{ voltar: undefined }} className={buttonClass('secondary', 'sm')}>
                    Criar conta
                  </Link>
                </>
              )
            )}
          </nav>
        </div>
      </header>
      <VerifyBanner />
      <main id="conteudo" className="mx-auto max-w-6xl px-4 pb-16 pt-6">
        <Outlet />
      </main>
      <Toaster />
    </>
  );
}

// ---------- Rotas ----------

const rootRoute = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: Layout,
  notFoundComponent: NotFoundPage,
});

const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: HomePage });

const backSearch = (s: Record<string, unknown>) => ({ voltar: str(s.voltar) });
const recSearch = (s: Record<string, unknown>) => ({ jogo: str(s.jogo) });

const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/entrar',
  validateSearch: backSearch,
  component: function SignInRoute() {
    return <SignInPage voltar={signInRoute.useSearch().voltar} />;
  },
});

const signUpRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/cadastro',
  validateSearch: backSearch,
  component: function SignUpRoute() {
    return <SignUpPage voltar={signUpRoute.useSearch().voltar} />;
  },
});

const forgotRoute = createRoute({ getParentRoute: () => rootRoute, path: '/esqueci-senha', component: ForgotPasswordPage });

const resetRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/redefinir-senha',
  validateSearch: (s: Record<string, unknown>) => ({ token: str(s.token), error: str(s.error) }),
  component: function ResetRoute() {
    const { token, error } = resetRoute.useSearch();
    return <ResetPasswordPage token={token} linkError={error} />;
  },
});

const accountRoute = createRoute({ getParentRoute: () => rootRoute, path: '/conta', component: AccountPage });

const panelByCodeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/p/$code',
  validateSearch: recSearch,
  component: function PanelByCodeRoute() {
    const { code } = panelByCodeRoute.useParams();
    const { jogo } = panelByCodeRoute.useSearch();
    const navigate = useNavigate({ from: panelByCodeRoute.fullPath });
    const me = useMe();
    const panel = usePanelByCode(code);
    if (panel.isLoading || me.isLoading) return <BoardSkeleton />;
    if (panel.isError) return <PanelError error={panel.error} />;
    const data = panel.data!;
    return (
      <PanelScreen
        panel={data}
        me={me.data ?? null}
        backTo={`/p/${code}`}
        selectedRecId={jogo}
        onSelect={(id) => navigate({ search: { jogo: id } })}
        onRotated={() => navigate({ to: '/paineis/$id', params: { id: data.id }, search: { jogo: undefined } })}
        onDeleted={() => navigate({ to: '/' })}
      />
    );
  },
});

const panelByIdRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/paineis/$id',
  validateSearch: recSearch,
  component: function PanelByIdRoute() {
    const { id } = panelByIdRoute.useParams();
    const { jogo } = panelByIdRoute.useSearch();
    const navigate = useNavigate({ from: panelByIdRoute.fullPath });
    const me = useMe();
    const panel = usePanelById(id);
    if (panel.isLoading || me.isLoading) return <BoardSkeleton />;
    if (panel.isError) return <PanelError error={panel.error} />;
    return (
      <PanelScreen
        panel={panel.data!}
        me={me.data ?? null}
        backTo={`/paineis/${id}`}
        selectedRecId={jogo}
        onSelect={(recId) => navigate({ search: { jogo: recId } })}
        onRotated={() => undefined}
        onDeleted={() => navigate({ to: '/' })}
      />
    );
  },
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  signInRoute,
  signUpRoute,
  forgotRoute,
  resetRoute,
  accountRoute,
  panelByCodeRoute,
  panelByIdRoute,
]);

export function createAppRouter(queryClient: QueryClient) {
  return createRouter({ routeTree, context: { queryClient }, defaultPreload: 'intent', scrollRestoration: true });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
