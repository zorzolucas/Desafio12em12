/**
 * Normaliza um título de jogo para comparação de duplicatas.
 * "The Witcher 3: Wild Hunt" -> "witcher 3 wild hunt"
 * "Pokémon™ Sword" -> "pokemon sword"
 */
export function normalizeTitle(title: string): string {
  return title
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^the /, '');
}
