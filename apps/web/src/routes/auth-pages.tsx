import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { handleSchema } from '@12for12/shared';
import { authClient, authErrorMessage } from '../lib/auth.ts';
import { toast } from '../stores/toast.ts';
import { Button, Field, FormError } from '../components/ui.tsx';

/** Só caminhos internos: evita redirecionar para fora do site. */
export function safeBack(path: string | undefined): string {
  return path && path.startsWith('/') && !path.startsWith('//') ? path : '/';
}

function AuthCard({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 py-10">
      <h1 className="text-4xl font-bold tracking-tight">{title}</h1>
      <div className="rounded-2xl border border-line bg-surface p-6">{children}</div>
      {footer && <div className="text-center text-muted">{footer}</div>}
    </div>
  );
}

export function SignInPage({ voltar }: { voltar?: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await authClient.signIn.email({ email, password });
    setBusy(false);
    if (error) return setError(authErrorMessage(error));
    await queryClient.invalidateQueries();
    await navigate({ href: safeBack(voltar) });
  };

  return (
    <AuthCard
      title="Entrar"
      footer={
        <>
          Ainda não tem conta?{' '}
          <Link to="/cadastro" search={{ voltar }} className="text-text underline">
            Criar conta
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="E-mail" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        <Field
          label="Senha"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        <FormError message={error} />
        <Button type="submit" variant="primary" busy={busy}>
          Entrar
        </Button>
        <Link to="/esqueci-senha" className="text-center text-sm text-muted underline hover:text-text">
          Esqueci minha senha
        </Link>
      </form>
    </AuthCard>
  );
}

export function SignUpPage({ voltar }: { voltar?: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [handle, setHandle] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [handleError, setHandleError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = handleSchema.safeParse(handle);
    if (!parsed.success) return setHandleError(parsed.error.issues[0]?.message ?? '@nome inválido');
    setHandleError(null);
    setBusy(true);
    setError(null);
    const { error } = await authClient.signUp.email({
      email,
      password,
      name: parsed.data,
      handle: parsed.data,
      callbackURL: safeBack(voltar),
    });
    setBusy(false);
    if (error) return setError(authErrorMessage(error));
    toast(`Conta criada. Confirme o e-mail que enviamos para ${email}.`);
    await queryClient.invalidateQueries();
    await navigate({ href: safeBack(voltar) });
  };

  return (
    <AuthCard
      title="Criar conta"
      footer={
        <>
          Já tem conta?{' '}
          <Link to="/entrar" search={{ voltar }} className="text-text underline">
            Entrar
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field
          label="@nome"
          autoComplete="username"
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
          hint="Aparece nas capas que você recomendar. De 3 a 20 caracteres: letras minúsculas, números ou _."
          error={handleError}
          required
          autoFocus
        />
        <Field label="E-mail" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <Field
          label="Senha"
          type="password"
          autoComplete="new-password"
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint="Pelo menos 8 caracteres."
          required
        />
        <FormError message={error} />
        <Button type="submit" variant="primary" busy={busy}>
          Criar conta
        </Button>
      </form>
    </AuthCard>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <AuthCard title="Redefinir senha">
      {sent ? (
        <p>Se existir uma conta com {email}, mandamos um link para criar uma senha nova. Ele vale por uma hora.</p>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            const { error } = await authClient.requestPasswordReset({
              email,
              redirectTo: `${window.location.origin}/redefinir-senha`,
            });
            setBusy(false);
            if (error) setError(authErrorMessage(error));
            else setSent(true);
          }}
        >
          <Field label="E-mail da conta" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
          <FormError message={error} />
          <Button type="submit" variant="primary" busy={busy}>
            Enviar link
          </Button>
        </form>
      )}
    </AuthCard>
  );
}

export function ResetPasswordPage({ token, linkError }: { token?: string; linkError?: string }) {
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!token || linkError) {
    return (
      <AuthCard title="Link expirado">
        <p className="mb-4">Esse link de redefinição não vale mais. Peça um novo.</p>
        <Link to="/esqueci-senha" className="underline">
          Pedir outro link
        </Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Criar senha nova">
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          const { error } = await authClient.resetPassword({ newPassword: password, token });
          setBusy(false);
          if (error) return setError(authErrorMessage(error));
          toast('Senha alterada. Entre com a senha nova.');
          await navigate({ to: '/entrar', search: { voltar: undefined } });
        }}
      >
        <Field
          label="Senha nova"
          type="password"
          autoComplete="new-password"
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint="Pelo menos 8 caracteres."
          required
          autoFocus
        />
        <FormError message={error} />
        <Button type="submit" variant="primary" busy={busy}>
          Salvar senha
        </Button>
      </form>
    </AuthCard>
  );
}
