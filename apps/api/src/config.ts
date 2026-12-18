import { z } from 'zod';

const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : undefined));

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  /** Domínio público (o projeto "web" na Vercel). A API responde no mesmo domínio via rewrites. */
  APP_URL: z.url(),
  BETTER_AUTH_SECRET: z.string().min(32, 'BETTER_AUTH_SECRET precisa de pelo menos 32 caracteres'),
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
  RATE_LIMIT_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(env: Record<string, string | undefined>): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Variáveis de ambiente inválidas: ${issues}`);
  }
  return parsed.data;
}
