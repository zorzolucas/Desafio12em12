import { createAuthClient } from 'better-auth/react';
import { inferAdditionalFields } from 'better-auth/client/plugins';

export const authClient = createAuthClient({
  basePath: '/api/auth',
  plugins: [inferAdditionalFields({ user: { handle: { type: 'string', required: true } } })],
});

/** Erros do Better Auth chegam como { error: { message, code } }. */
export function authErrorMessage(error: { message?: string; code?: string } | null | undefined): string {
  if (!error) return 'Algo deu errado. Tente de novo.';
  const byCode: Record<string, string> = {
    INVALID_EMAIL_OR_PASSWORD: 'E-mail ou senha incorretos.',
    USER_ALREADY_EXISTS: 'Já existe uma conta com esse e-mail.',
    USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'Já existe uma conta com esse e-mail.',
    PASSWORD_TOO_SHORT: 'A senha precisa de pelo menos 8 caracteres.',
    INVALID_PASSWORD: 'Senha incorreta.',
    INVALID_TOKEN: 'Esse link expirou. Peça um novo.',
    HANDLE_TAKEN: 'Esse @nome já está em uso.',
    TOO_MANY_REQUESTS: 'Muitas tentativas. Espere um minuto e tente de novo.',
  };
  return (error.code && byCode[error.code]) || error.message || 'Algo deu errado. Tente de novo.';
}
