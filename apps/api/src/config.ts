import { z } from 'zod';

const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : undefined));

const envSchema = z.object({
  /** A integração da Neon na Vercel cria DATABASE_URL (e POSTGRES_URL, aceita como alternativa). */
  DATABASE_URL: z.string().min(1, 'Defina DATABASE_URL'),
  /** Endereço público do site. Na Vercel, sai sozinho do domínio de produção do projeto. */
  APP_URL: z.url('Defina APP_URL'),
  /** Opcional: sem ela, o app gera uma chave e guarda no banco (tabela app_secrets). */
  BETTER_AUTH_SECRET: optional.pipe(z.string().min(32, 'BETTER_AUTH_SECRET precisa de pelo menos 32 caracteres').optional()),
  RESEND_API_KEY: optional,
  EMAIL_FROM: z.string().default('12 for 12 <no-reply@localhost>'),
  TWITCH_CLIENT_ID: optional,
  TWITCH_CLIENT_SECRET: optional,
  STEAMGRIDDB_API_KEY: optional,
  OPENAI_API_KEY: optional,
  MODERATION_THRESHOLD_SEXUAL: z.coerce.number().min(0).max(1).default(0.5),
  MODERATION_THRESHOLD_VIOLENCE: z.coerce.number().min(0).max(1).default(0.5),
  R2_ACCOUNT_ID: optional,
  R2_ACCESS_KEY_ID: optional,
  R2_SECRET_ACCESS_KEY: optional,
  R2_BUCKET: optional,
  R2_PUBLIC_BASE_URL: optional,
  /** Vercel Blob: a Vercel injeta uma destas ao ligar a loja ao projeto. */
  BLOB_READ_WRITE_TOKEN: optional,
  BLOB_STORE_ID: optional,
  RATE_LIMIT_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(env: Record<string, string | undefined>): AppConfig {
  const productionHost = env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  const parsed = envSchema.safeParse({
    ...env,
    DATABASE_URL: env.DATABASE_URL?.trim() || env.POSTGRES_URL?.trim() || undefined,
    APP_URL: env.APP_URL?.trim() || (productionHost ? `https://${productionHost}` : undefined),
  });
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Variáveis de ambiente inválidas: ${issues}`);
  }
  return parsed.data;
}
