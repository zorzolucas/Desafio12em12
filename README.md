# Desafio 12 em 12

Um painel compartilhado em que até 12 amigos recomendam, cada um, um jogo para o dono jogar. O dono compartilha um link com código único e acompanha cada jogo com status, horas, nota e resenha.

A especificação completa (decisões, modelo de dados, matriz de permissões e rotas) está no documento "12 for 12 — Especificação v1".

## Estado atual

| Parte | Estado |
| --- | --- |
| `packages/shared` | Pronto: `normalizeTitle`, schemas Zod da API, códigos de erro, URLs de capa |
| `packages/db` | Pronto: schema Drizzle, migration inicial e seed de plataformas |
| `apps/api` | Pronto: regras de negócio, rotas Hono, Better Auth, integrações (IGDB, SteamGridDB, R2, OpenAI, Resend) |
| `apps/web` | Pronto: SPA React + Vite com conta, painéis, recomendação com upload e recorte, progresso, conversa e reordenação |

## Estrutura

```text
apps/api            API Hono (src/index.ts é a entrada da Vercel)
  src/domain        regras de negócio, sem dependência de HTTP
  src/integrations  IGDB, SteamGridDB, R2, moderação, e-mail, sharp
  src/dev           substitutos locais usados só pelo dev-server
  test/             testes de domínio e ponta a ponta com PGlite
apps/web            SPA React + Vite
  src/lib           cliente hc tipado, Better Auth, consultas (TanStack Query), permissões
  src/components    grade do painel, recomendação, painel lateral do jogo, UI base
  src/routes        páginas (TanStack Router, rotas em src/router.tsx)
packages/db         schema Drizzle, migrations e conexão com o Neon
packages/shared     schemas Zod, normalizeTitle e códigos de erro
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

São dois projetos apontando para este repositório.

1. **`api`:** Root Directory `apps/api`. A Vercel detecta o Hono em `src/index.ts`. Configure as variáveis de `apps/api/.env.example`, com `APP_URL` igual ao domínio público do projeto `web`.
2. **`web`:** Root Directory `apps/web`, build `vite build`, saída `dist`. Em `apps/web/vercel.json`, troque `TROQUE-PELO-PROJETO-API` pelo domínio do projeto `api`. Os rewrites mandam `/api/*` e `/p/*` para a API, então o navegador só fala com um domínio e os cookies funcionam.
3. **Banco:** aplique as migrations no Neon com `DATABASE_URL=... pnpm --filter @12for12/db migrate`.

## Banco

```bash
pnpm db:generate                                   # nova migration a partir do schema
DATABASE_URL=... pnpm --filter @12for12/db migrate # aplica no Neon
```

## Regras que valem lembrar

- Toda escrita nas recomendações de um painel trava a linha do painel (`SELECT … FOR UPDATE`). Por isso o driver de produção é o `neon-serverless` (WebSocket), não o HTTP.
- `author_id` com `ON DELETE SET NULL` implementa a anonimização na exclusão de conta.
- Arquivos no R2 são apagados depois do commit; falha vira log.
- O front esconde ou mostra ações com um espelho da matriz de permissões (`apps/web/src/lib/permissions.ts`), mas quem decide é a API.

## Conferir no primeiro deploy

- [ ] Campos de `external_games` no IGDB (`external_game_source` x `category`) e IDs de plataforma do seed (Switch 2 e Steam Deck estão sem ID).
- [ ] URL da capa vertical da Steam (`library_600x900.jpg`) para jogos recentes.
- [ ] Se a CDN da Vercel cacheia `/api/games/search` mesmo com cookie de sessão; senão, cachear em `app_cache`.
- [ ] `sharp` no empacotamento da Vercel; se falhar, fixar a versão.
- [ ] Se o build da Vercel resolve os pacotes do workspace (`@12for12/*` exportam `.ts`); senão, adicionar um bundle com esbuild/tsup.
- [ ] Funções e Neon na mesma região.
- [ ] Rewrites do projeto `web` repassando o cookie de sessão do Better Auth.
