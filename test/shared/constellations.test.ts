import { describe, expect, it } from 'vitest';
import { bonus, findCycle, starMultiplier, weavers } from '../../src/shared/constellations.ts';
import type { Constellation } from '../../src/shared/types.ts';
import { fixture, link, star } from './fixture.ts';

const stars = Array.from({ length: 20 }, (_, i) => star(i, i * 100, 0));

describe('findCycle', () => {
  it('closes a triangle, listing stars in cycle order with the existing links', () => {
    expect(findCycle([link(10, 0, 2), link(11, 2, 1)], 0, 1)).toEqual({ stars: [0, 2, 1], links: [10, 11] });
  });

  it('picks the lower ids between equal routes', () => {
    const links = [link(10, 0, 5), link(11, 5, 1), link(12, 0, 3), link(13, 3, 1)];
    expect(findCycle(links, 0, 1)).toEqual({ stars: [0, 3, 1], links: [12, 13] });
  });

  it('ignores unconnected stars and rings over eight stars', () => {
    expect(findCycle([link(10, 0, 2)], 0, 1)).toBeNull();
    const path = Array.from({ length: 8 }, (_, i) => link(10 + i, i, i + 1));
    expect(findCycle(path, 0, 8)).toBeNull();
    expect(findCycle(path.slice(0, 7), 0, 7)?.stars).toHaveLength(8);
  });
});

describe('bonuses', () => {
  const triangle: Constellation = { id: 1, stars: [0, 1, 2], links: [10, 11, 12] };
  const links = (third: string) => [link(10, 0, 1), link(11, 1, 2), link(12, 0, 2, third)];

  it('multiplies a one-player triangle by 1.5', () => {
    const s = fixture(stars, { links: links('p1'), constellations: [triangle] });
    expect(weavers(s, triangle)).toBe(1);
    expect(bonus(s, triangle)).toBe(0.5);
    expect(starMultiplier(s, 0)).toBe(1.5);
    expect(starMultiplier(s, 5)).toBe(1);
  });

  it('multiplies a two-player triangle by 1.75', () => {
    const s = fixture(stars, { links: links('p2'), constellations: [triangle] });
    expect(weavers(s, triangle)).toBe(2);
    expect(starMultiplier(s, 0)).toBe(1.75);
  });

  it('caps a much-shared star at 5', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ id: i, stars: [0, 1, 2], links: [10, 11, 12] }));
    const s = fixture(stars, { links: links('p2'), constellations: many });
    expect(starMultiplier(s, 0)).toBe(5);
  });
});
