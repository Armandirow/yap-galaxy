import { describe, expect, it } from 'vitest';
import { structureRate } from '../../src/shared/economy.ts';
import type { Structure } from '../../src/shared/types.ts';
import { world } from './fixture.ts';

const rate = (n: number, weavers = 1) =>
  structureRate(world(), { id: 1, stars: Array(n).fill(0), links: [], weavers, target: null, buildings: [] } as Structure);

describe('what size pays', () => {
  it('is 0.2 x (N - 2) squared, half again for two weavers', () => {
    expect([3, 4, 6, 12].map((n) => rate(n))).toEqual([0.2, 0.8, 3.2, 20].map((v) => expect.closeTo(v)));
    expect(rate(6, 2)).toBeCloseTo(4.8);
    expect(rate(12)).toBeGreaterThan(6 * rate(6));
  });

  it('never pays more for cutting a shape in two with a link', () => {
    for (let n = 4; n <= 60; n++) {
      for (let a = 3; a < n; a++) expect(rate(a) + rate(n + 2 - a)).toBeLessThanOrEqual(rate(n) + 1e-9);
    }
  });

  it('never pays more for meshing the same stars into triangles', () => {
    // A triangulation of V stars, h of them on its edge, has 2V - h - 2 triangles.
    for (let stars = 4; stars <= 60; stars++) {
      for (let edge = 3; edge <= stars; edge++) expect((2 * stars - edge - 2) * rate(3)).toBeLessThan(rate(stars));
    }
  });
});
