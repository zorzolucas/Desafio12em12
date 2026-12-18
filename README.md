# Desafio 12 em 12

Um painel compartilhado em que até 12 amigos recomendam, cada um, um jogo para o dono jogar. O dono compartilha um link com código único e acompanha cada jogo com status, horas, nota e resenha.

A especificação completa (decisões, modelo de dados, matriz de permissões e rotas) está no documento "12 for 12 — Especificação v1".

## Estado atual

| Parte | Estado |
| --- | --- |
| `packages/shared` | Pronto: `normalizeTitle`, schemas Zod da API, códigos de erro |
| `packages/db` | Pronto: schema Drizzle, migration inicial e seed de plataformas |
| `apps/api` | Pronto: regras de negócio, rotas Hono, Better Auth, integrações (IGDB, SteamGridDB, R2, OpenAI, Resend) |
| `apps/web` | A fazer: SPA React + Vite |

## Estrutura

```text
apps/api         API Hono (src/index.ts é a entrada da Vercel)
  src/domain     regras de negócio, sem dependência de HTTP
  src/integrations  IGDB, SteamGridDB, R2, moderação, e-mail, sharp
  test/          testes de domínio e ponta a ponta com PGlite
packages/db      schema Drizzle, migrations e conexão com o Neon
packages/shared  schemas Zod, normalizeTitle e códigos de erro
```

## Rodando localmente

Requisitos: Node 22+ e pnpm 10.

```bash
pnpm install
cp apps/api/.env.example apps/api/.env   # preencha BETTER_AUTH_SECRET
pnpm dev:api                              # http://localhost:8787
```

Com `DATABASE_URL=pglite`, a API usa um Postgres embutido em `apps/api/.pglite-dev`, já com as migrations. Sem as chaves externas, os e-mails vão para o console, o catálogo responde 502 e o upload de capas fica desligado.

## Testes

```bash
pnpm test        # Vitest em todos os pacotes
pnpm typecheck   # tsc em todos os pacotes
```

Os testes de `apps/api` sobem um Postgres em memória (PGlite) com as migrations reais e cobrem limite de 12, duplicatas, fases, permissões, banimento, anonimização, upload com moderação e a prévia do link.

## Banco

```bash
pnpm db:generate                                   # nova migration a partir do schema
DATABASE_URL=... pnpm --filter @12for12/db migrate # aplica no Neon
```

## Regras que valem lembrar

- Toda escrita nas recomendações de um painel trava a linha do painel (`SELECT … FOR UPDATE`). Por isso o driver de produção é o `neon-serverless` (WebSocket), não o HTTP.
- `author_id` com `ON DELETE SET NULL` implementa a anonimização na exclusão de conta.
- Arquivos no R2 são apagados depois do commit; falha vira log.

## Conferir no primeiro deploy

- [ ] Campos de `external_games` no IGDB (`external_game_source` x `category`) e IDs de plataforma do seed (Switch 2 e Steam Deck estão sem ID).
- [ ] URL da capa vertical da Steam (`library_600x900.jpg`) para jogos recentes.
- [ ] Se a CDN da Vercel cacheia `/api/games/search` mesmo com cookie de sessão; senão, cachear em `app_cache`.
- [ ] `sharp` no empacotamento da Vercel; se falhar, fixar a versão.
- [ ] Se o build da Vercel resolve os pacotes do workspace (`@12for12/*` exportam `.ts`); senão, adicionar um bundle com esbuild/tsup.
- [ ] Funções e Neon na mesma região.
