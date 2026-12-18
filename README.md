# Desafio 12 em 12

Um painel compartilhado em que até 12 amigos recomendam, cada um, um jogo para o dono jogar. O dono compartilha um link com código único e acompanha cada jogo com status, horas, nota e resenha.

A especificação completa (decisões, modelo de dados, matriz de permissões e rotas) está no documento "12 for 12 — Especificação v1".

## Estado atual

| Parte | Estado |
| --- | --- |
| `packages/shared` | Pronto: `normalizeTitle`, schemas Zod da API, códigos de erro, URLs de capa |
| `packages/db` | Pronto: schema Drizzle, migrations (inicial, seed de plataformas, segredos do app) |
| `apps/api` | Pronto: regras de negócio, rotas Hono, Better Auth, integrações (IGDB, loja da Steam, SteamGridDB, Vercel Blob ou R2, OpenAI, Resend) |
| `apps/web` | Pronto: SPA React + Vite com conta, painéis, recomendação com upload e recorte, progresso, conversa e reordenação |

## Estrutura

```text
apps/api            API Hono (src/vercel.ts é a entrada da função na Vercel)
  src/domain        regras de negócio, sem dependência de HTTP
  src/integrations  IGDB, loja da Steam, SteamGridDB, Vercel Blob, R2, moderação, e-mail, sharp
  src/dev           substitutos locais usados só pelo dev-server
  test/             testes de domínio e ponta a ponta com PGlite
apps/web            SPA React + Vite
  src/lib           cliente hc tipado, Better Auth, consultas (TanStack Query), permissões
  src/components    grade do painel, recomendação, painel lateral do jogo, UI base
  src/routes        páginas (TanStack Router, rotas em src/router.tsx)
packages/db         schema Drizzle, migrations e conexão com o Neon
packages/shared     schemas Zod, normalizeTitle e códigos de erro
scripts/            build da Vercel (Build Output API)
```

O front chama a API pelo cliente `hc` do Hono, tipado direto das rotas (`@12for12/api/app-type`), sem gerar código.

## Rodando localmente

Requisitos: Node 22+ e pnpm 10.

```bash
pnpm install
pnpm dev:api   # http://localhost:8787
pnpm dev:web   # http://localhost:5173 (encaminha /api para a 8787)
```

Sem `.env`, o `dev:api` sobe com tudo local e já dá para usar o site de ponta a ponta:

- **Banco:** Postgres embutido (PGlite) em `apps/api/.pglite-dev`, com as migrations.
- **Catálogo:** 20 jogos de exemplo, no lugar do IGDB.
- **Capas enviadas:** ficam na memória, servidas em `/dev-uploads`.
- **Moderação:** liberada, com aviso no log.
- **E-mails:** impressos no console, inclusive o link de verificação. Abra esse link para confirmar a conta.

Para usar serviços reais, copie `apps/api/.env.example` para `apps/api/.env` e preencha as chaves.

## Testes

```bash
pnpm test        # Vitest em todos os pacotes
pnpm typecheck   # tsc em todos os pacotes
```

- **`apps/api`:** sobe um Postgres em memória (PGlite) com as migrations reais. Cobre limite de 12, duplicatas, fases, permissões, banimento, anonimização, upload com moderação e a prévia do link.
- **`apps/web`:** usa Testing Library. Cobre permissões no front, horas e notas, o controle de meia estrela e a grade do painel.

## Deploy na Vercel

É **um projeto só**, com a raiz do repositório como Root Directory. O `vercel.json` manda a Vercel rodar `scripts/vercel-build.mjs`, que monta `.vercel/output` no formato Build Output API:

- `static/` com o front (`apps/web/dist`). Qualquer caminho que não seja arquivo cai no `index.html`.
- `functions/api.func/` com a API inteira num arquivo só (esbuild), o `sharp` com binários de Linux e o `index.html` para a prévia de link. Atende `/api/*` e `/p/:code`, na região `gru1` (São Paulo).
- No deploy de **produção**, o build aplica as migrations antes de tudo. Em preview, não mexe no banco.

Como o front e a API estão no mesmo domínio, não há rewrites entre projetos nem configuração de CORS.

### Variáveis

| Variável | De onde vem |
| --- | --- |
| `DATABASE_URL` | Sozinha, ao ligar um banco **Neon** ao projeto (Storage → Neon). Use a região São Paulo (`aws-sa-east-1`). |
| `BLOB_READ_WRITE_TOKEN` ou `BLOB_STORE_ID` | Sozinha, ao ligar uma loja **Vercel Blob pública** ao projeto. Sem ela, o upload de capas fica desligado. |
| `APP_URL` | Opcional. Sem ela, usa o domínio de produção do projeto (`VERCEL_PROJECT_PRODUCTION_URL`). Defina se usar domínio próprio. |
| `BETTER_AUTH_SECRET` | Opcional. Sem ela, o app gera uma chave na primeira requisição e guarda na tabela `app_secrets`. |
| `RESEND_API_KEY`, `EMAIL_FROM` | Você. Sem elas, **a confirmação de e-mail fica desligada**: contas novas já nascem confirmadas e as antigas valem como confirmadas. O link de nova senha aparece só no log da função. A Resend exige domínio próprio para mandar para qualquer pessoa. |
| `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET` | Você (aplicativo na Twitch, conta com 2FA). Sem elas, a busca usa a **loja da Steam**, sem chave: aparecem só jogos que estão na Steam, e exclusivos de console entram à mão. Com elas, o IGDB vira a busca. |
| `OPENAI_API_KEY` | Você. Sem ela, todo upload de capa é recusado (na dúvida, não publica). |
| `STEAMGRIDDB_API_KEY` | Você. Opcional: capas alternativas. |

Depois de criar ou mudar variáveis, faça um **Redeploy** para elas valerem.

### Testar o build da Vercel na sua máquina

```bash
node scripts/vercel-build.mjs   # gera .vercel/output (sem banco, pula as migrations)
```

Para testar a função gerada contra um Postgres local, aponte `NEON_WS_PROXY` para um proxy WebSocket→TCP (o driver do Neon só fala WebSocket) e rode `VERCEL_ENV=production` com `DATABASE_URL` do Postgres local.

## Banco

```bash
pnpm db:generate                                          # nova migration a partir do schema
DATABASE_URL=... node packages/db/scripts/migrate.mjs     # aplica (o deploy de produção já faz isso)
```

## Regras que valem lembrar

- Jogos vêm de três origens: IGDB, loja da Steam ou cadastro à mão. A loja da Steam é consultada sem chave (busca com `category1=998`, só jogos, e `appdetails` para confirmar no servidor que o ID é um jogo). Nunca pedimos a chave da Steam Web API de ninguém: a Valve orienta a não compartilhá-la e ela é usada em golpes de troca.
- Duplicata no painel: mesma linha de `games` (mesmo ID do IGDB ou da Steam); manual com qualquer um pelo título normalizado; Steam com IGDB pelo ID da Steam, ou pelo título quando o jogo do IGDB não tem ID da Steam.
- A capa vertical da Steam é `library_600x900_2x.jpg` (600×900). O `library_600x900.jpg` vem em 300×450 e só serve de miniatura. Nem todo jogo tem capa vertical: o front cai no card gerado.

- Toda escrita nas recomendações de um painel trava a linha do painel (`SELECT … FOR UPDATE`). Por isso o driver de produção é o `neon-serverless` (WebSocket), não o HTTP.
- `author_id` com `ON DELETE SET NULL` implementa a anonimização na exclusão de conta.
- Arquivos de capa (Blob ou R2) são apagados depois do commit; falha vira log.
- O front esconde ou mostra ações com um espelho da matriz de permissões (`apps/web/src/lib/permissions.ts`), mas quem decide é a API.

## Conferir no primeiro deploy

- [ ] Campos de `external_games` no IGDB (`external_game_source` x `category`) e IDs de plataforma do seed (Switch 2 e Steam Deck estão sem ID).
- [ ] Se a CDN da Vercel cacheia `/api/games/search` mesmo com cookie de sessão; senão, cachear em `app_cache`.
- [ ] URL pública que o Vercel Blob devolve igual à montada pelo app (se não, aparece um aviso no log).
