import { describe, expect, it } from 'vitest';
import { normalizeTitle } from './normalize-title.ts';

describe('normalizeTitle', () => {
  it.each([
    ['The Witcher 3: Wild Hunt', 'witcher 3 wild hunt'],
    ['Witcher 3 Wild Hunt', 'witcher 3 wild hunt'],
    ['Pokémon™ Sword', 'pokemon sword'],
    ['  HOLLOW   KNIGHT ', 'hollow knight'],
    ['Ōkami', 'okami'],
    ['NieR:Automata', 'nier automata'],
    ['Theme Hospital', 'theme hospital'],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeTitle(input)).toBe(expected);
  });

  it('tira "the" só do começo', () => {
    expect(normalizeTitle('Into the Breach')).toBe('into the breach');
  });
});
