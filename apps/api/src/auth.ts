import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { eq } from 'drizzle-orm';
import { handleSchema } from '@12for12/shared';
import { schema, user as userTable, type Database } from '@12for12/db';
import type { AppConfig } from './config.ts';
import { resetPasswordEmail, verificationEmail } from './integrations/mailer.ts';
import type { Logger, Mailer } from './ports.ts';

export type AuthServices = {
  config: Pick<AppConfig, 'APP_URL' | 'RATE_LIMIT_ENABLED'>;
  secret: string;
  /** Sem envio de e-mail, a conta nasce confirmada e nada é enviado no cadastro. */
  emailEnabled: boolean;
  mailer: Mailer;
  log: Logger;
  /** Apaga os painéis da pessoa antes de o Better Auth remover a linha em user. */
  onBeforeDeleteUser: (userId: string) => Promise<void>;
};

/**
 * Uma instância por requisição, porque a conexão com o banco também é por
 * requisição (funções serverless). Sessões e limite de tentativas ficam no banco.
 */
export function createAuth(db: Database, s: AuthServices) {
  return betterAuth({
    appName: '12 for 12',
    baseURL: s.config.APP_URL,
    basePath: '/api/auth',
    secret: s.secret,
    trustedOrigins: [s.config.APP_URL],
    database: drizzleAdapter(db, { provider: 'pg', schema }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      // Login liberado sem verificação; interagir nos painéis exige e-mail verificado.
      requireEmailVerification: false,
      sendResetPassword: async ({ user, url }) => {
        await s.mailer.send(resetPasswordEmail(user.email, url));
      },
    },
    emailVerification: {
      sendOnSignUp: s.emailEnabled,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => {
        await s.mailer.send(verificationEmail(user.email, url));
      },
    },
    user: {
      additionalFields: {
        handle: { type: 'string', required: true, input: true },
      },
      deleteUser: {
        enabled: true,
        beforeDelete: async (user) => {
          await s.onBeforeDeleteUser(user.id);
        },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const parsed = handleSchema.safeParse((user as { handle?: unknown }).handle);
            if (!parsed.success) {
              throw new APIError('BAD_REQUEST', {
                code: 'VALIDATION',
                message: 'Escolha um @nome com 3 a 20 caracteres: letras minúsculas, números ou _',
              });
            }
            const [taken] = await db
              .select({ id: userTable.id })
              .from(userTable)
              .where(eq(userTable.handle, parsed.data))
              .limit(1);
            if (taken) throw new APIError('BAD_REQUEST', { code: 'HANDLE_TAKEN', message: 'Esse @nome já está em uso' });
            return { data: { ...user, handle: parsed.data, ...(s.emailEnabled ? {} : { emailVerified: true }) } };
          },
        },
      },
    },
    rateLimit: {
      enabled: s.config.RATE_LIMIT_ENABLED,
      storage: 'database',
      window: 60,
      max: 60,
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
