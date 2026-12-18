ALTER TYPE "public"."game_source" ADD VALUE 'steam';--> statement-breakpoint
CREATE UNIQUE INDEX "games_steam_app_id_unique" ON "games" USING btree ("steam_app_id") WHERE igdb_id is null;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_manual_has_no_ids" CHECK (("games"."source" = 'manual') = ("games"."igdb_id" is null and "games"."steam_app_id" is null));