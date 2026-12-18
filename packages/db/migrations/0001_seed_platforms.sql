-- Custom SQL migration file, put your code below! --
-- Plataformas onde o dono jogou. igdb_platform_id ordena as sugestões quando o
-- jogo veio do catálogo; os nulos ainda precisam ser conferidos na API do IGDB.
INSERT INTO "platforms" ("id", "slug", "name", "igdb_platform_id") VALUES
  (1, 'pc', 'PC', 6),
  (2, 'ps5', 'PlayStation 5', 167),
  (3, 'ps4', 'PlayStation 4', 48),
  (4, 'xbox-series', 'Xbox Series X|S', 169),
  (5, 'xbox-one', 'Xbox One', 49),
  (6, 'switch', 'Nintendo Switch', 130),
  (7, 'switch-2', 'Nintendo Switch 2', NULL),
  (8, 'steam-deck', 'Steam Deck', NULL),
  (9, 'mac', 'Mac', 14),
  (10, 'linux', 'Linux', 3),
  (11, 'ios', 'iOS', 39),
  (12, 'android', 'Android', 34),
  (13, 'outra', 'Outra', NULL);
