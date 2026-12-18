import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { user } from './auth-schema.ts';

export * from './auth-schema.ts';

export const panelStatus = pgEnum('panel_status', ['collecting', 'in_progress', 'finished']);
export const gameStatus = pgEnum('game_status', ['not_started', 'playing', 'completed', 'dropped']);
export const gameSource = pgEnum('game_source', ['igdb', 'manual', 'steam']);
export const coverSource = pgEnum('cover_source', ['igdb', 'steam', 'steamgriddb', 'upload']);

const tz = { withTimezone: true } as const;
const timestamps = {
  createdAt: timestamp('created_at', tz).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', tz)
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const panels = pgTable(
  'panels',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    /** Código do link de convite (nanoid). Rotacionável; separado do ID. */
    inviteCode: text('invite_code').notNull().unique(),
    status: panelStatus('status').notNull().default('collecting'),
    /** Primeira entrada em "Em andamento". Só exibição. */
    startedAt: timestamp('started_at', tz),
    /** Primeira entrada em "Encerrado". Só exibição. */
    finishedAt: timestamp('finished_at', tz),
    ...timestamps,
  },
  (t) => [index('panels_owner_idx').on(t.ownerId)],
);

export const panelMembers = pgTable(
  'panel_members',
  {
    panelId: uuid('panel_id')
      .notNull()
      .references(() => panels.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    joinedAt: timestamp('joined_at', tz).notNull().defaultNow(),
    /** Não nulo = banido. */
    bannedAt: timestamp('banned_at', tz),
  },
  (t) => [primaryKey({ columns: [t.panelId, t.userId] }), index('panel_members_user_idx').on(t.userId)],
);

export const platforms = pgTable('platforms', {
  id: smallint('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  igdbPlatformId: integer('igdb_platform_id').unique(),
});

export const games = pgTable(
  'games',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    source: gameSource('source').notNull(),
    /** Só nos jogos do IGDB. Jogos de catálogo (IGDB ou Steam) têm uma linha só, compartilhada entre painéis. */
    igdbId: integer('igdb_id').unique(),
    /** Nos jogos da Steam é a chave; nos do IGDB vem de external_games, quando existe. */
    steamAppId: integer('steam_app_id'),
    title: text('title').notNull(),
    normalizedTitle: text('normalized_title').notNull(),
    igdbCoverImageId: text('igdb_cover_image_id'),
    igdbPlatformIds: integer('igdb_platform_ids').array(),
    releaseYear: smallint('release_year'),
    ...timestamps,
  },
  (t) => [
    check('games_igdb_id_matches_source', sql`(${t.source} = 'igdb') = (${t.igdbId} is not null)`),
    // Manual não tem ID de catálogo nenhum; Steam (sem igdb_id) precisa do ID da Steam.
    // Escrito sem citar 'steam': o valor novo do enum não pode ser usado na mesma transação da migration.
    check('games_manual_has_no_ids', sql`(${t.source} = 'manual') = (${t.igdbId} is null and ${t.steamAppId} is null)`),
    uniqueIndex('games_steam_app_id_unique').on(t.steamAppId).where(sql`igdb_id is null`),
  ],
);

export const recommendations = pgTable(
  'recommendations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    panelId: uuid('panel_id')
      .notNull()
      .references(() => panels.id, { onDelete: 'cascade' }),
    /** Null = usuário removido (anonimizado). */
    authorId: text('author_id').references(() => user.id, { onDelete: 'set null' }),
    gameId: uuid('game_id')
      .notNull()
      .references(() => games.id, { onDelete: 'restrict' }),
    position: smallint('position').notNull(),
    coverSource: coverSource('cover_source'),
    /** image_id do IGDB, appid da Steam, URL do SteamGridDB ou chave no R2. */
    coverRef: text('cover_ref'),
    status: gameStatus('status').notNull().default('not_started'),
    startedAt: timestamp('started_at', tz),
    finishedAt: timestamp('finished_at', tz),
    /** Meias-estrelas: 0 a 10. */
    rating: smallint('rating'),
    review: text('review'),
    minutesPlayed: integer('minutes_played'),
    platformId: smallint('platform_id').references(() => platforms.id),
    /** Selo "editado pelo dono". */
    ownerEditedAt: timestamp('owner_edited_at', tz),
    ...timestamps,
  },
  (t) => [
    unique('rec_panel_author_uq').on(t.panelId, t.authorId),
    unique('rec_panel_game_uq').on(t.panelId, t.gameId),
    index('rec_panel_position_idx').on(t.panelId, t.position),
    index('rec_author_idx').on(t.authorId),
    check('rec_rating_range', sql`${t.rating} between 0 and 10`),
    check('rec_rating_needs_play', sql`${t.rating} is null or ${t.status} <> 'not_started'`),
    check('rec_minutes_non_negative', sql`${t.minutesPlayed} >= 0`),
    check('rec_cover_pair', sql`(${t.coverSource} is null) = (${t.coverRef} is null)`),
  ],
);

export const comments = pgTable(
  'comments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    recommendationId: uuid('recommendation_id')
      .notNull()
      .references(() => recommendations.id, { onDelete: 'cascade' }),
    /** Null = usuário removido (anonimizado). */
    authorId: text('author_id').references(() => user.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    editedAt: timestamp('edited_at', tz),
    createdAt: timestamp('created_at', tz).notNull().defaultNow(),
  },
  (t) => [
    index('comments_rec_created_idx').on(t.recommendationId, t.createdAt),
    index('comments_author_idx').on(t.authorId),
    check('comments_body_length', sql`char_length(${t.body}) between 1 and 2000`),
  ],
);

/** Estado que não pode morar na memória das funções (token da Twitch, por exemplo). */
export const appCache = pgTable('app_cache', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at', tz).notNull(),
});

/**
 * Segredos que o próprio app gera na primeira execução e guarda no banco,
 * para ninguém precisar criar e colar à mão (ex.: a chave do Better Auth).
 */
export const appSecrets = pgTable('app_secrets', {
  name: text('name').primaryKey(),
  value: text('value').notNull(),
  createdAt: timestamp('created_at', tz).notNull().defaultNow(),
});
