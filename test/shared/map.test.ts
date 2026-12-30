import { describe, expect, it } from 'vitest';
import { CELL, JITTER } from '../../src/shared/balance.ts';
import { cellOf, clicksNeeded, distFromCentre, starAt, starId, starsIn, startStars } from '../../src/shared/map.ts';

describe('map', () => {
  it('round-trips a cell through its id', () => {
    for (const [i, j] of [[0, 0], [-4096, -4096], [4095, 4095], [-3, 7]] as const) {
      expect(cellOf(starId(i, j))).toEqual({ i, j });
    }
  });

  it('places one integer star per cell, deterministically and within jitter', () => {
    for (let i = -5; i <= 5; i++) {
      for (let j = -5; j <= 5; j++) {
        const s = starAt(7, starId(i, j))!;
        expect(s).toEqual(starAt(7, starId(i, j)));
        expect(Number.isInteger(s.x) && Number.isInteger(s.y)).toBe(true);
        expect(Math.abs(s.x - i * CELL)).toBeLessThanOrEqual(JITTER);
        expect(Math.abs(s.y - j * CELL)).toBeLessThanOrEqual(JITTER);
      }
    }
    expect(starAt(7, starId(3, 3))).not.toEqual(starAt(8, starId(3, 3)));
  });

  it('has nothing outside the grid', () => {
    expect(starAt(1, -1)).toBeNull();
    expect(starAt(1, 8192 * 8192)).toBeNull();
    expect(starAt(1, 1.5)).toBeNull();
    expect(starsIn(1, 4095 * CELL - 40, 0, 4200 * CELL, 40).every((s) => cellOf(s.id).i <= 4095)).toBe(true);
  });

  it('keeps every neighbour within link range and apart', () => {
    for (let seed = 1; seed <= 5; seed++) {
      for (let i = -10; i < 10; i++) {
        for (let j = -10; j < 10; j++) {
          const a = starAt(seed, starId(i, j))!;
          for (const [di, dj] of [[1, 0], [0, 1], [1, 1], [1, -1]] as const) {
            const b = starAt(seed, starId(i + di, j + dj))!;
            const d = Math.hypot(a.x - b.x, a.y - b.y);
            expect(d).toBeGreaterThanOrEqual(80);
            expect(d).toBeLessThanOrEqual(260);
          }
        }
      }
    }
  });

  it('rolls magnitudes near 70/22/8', () => {
    const count = { 1: 0, 2: 0, 4: 0 };
    for (let i = 0; i < 100; i++) for (let j = 0; j < 100; j++) count[starAt(3, starId(i, j))!.mag]++;
    expect(count[1] / 10_000).toBeCloseTo(0.7, 1);
    expect(count[2] / 10_000).toBeCloseTo(0.22, 1);
    expect(count[4] / 10_000).toBeCloseTo(0.08, 1);
  });

  it('finds exactly the stars inside a rectangle', () => {
    const found = starsIn(2, -130, -130, 130, 130).map((s) => s.id);
    for (let i = -3; i <= 3; i++) {
      for (let j = -3; j <= 3; j++) {
        const s = starAt(2, starId(i, j))!;
        expect(found.includes(s.id)).toBe(Math.abs(s.x) <= 130 && Math.abs(s.y) <= 130);
      }
    }
  });

  it('asks more clicks the farther out a star is', () => {
    const star = (x: number, y: number) => ({ id: 0, x, y, mag: 1 as const });
    expect(clicksNeeded(star(0, 0))).toBe(3);
    expect(clicksNeeded(star(300, 0))).toBe(12);
    expect(clicksNeeded(star(180, 240))).toBe(12);
    expect(clicksNeeded(star(0, -600))).toBe(27);
    expect(distFromCentre(star(3, 4))).toBe(5);
  });

  it('opens with three stars, and four more per start level', () => {
    expect(startStars(0)).toEqual([starId(0, 0), starId(1, 0), starId(0, 1)]);
    const more = startStars(2);
    expect(more).toHaveLength(11);
    expect(new Set(more).size).toBe(11);
    expect(startStars(5)).toHaveLength(23);
    for (const s of startStars(5)) expect(Math.max(Math.abs(cellOf(s).i), Math.abs(cellOf(s).j))).toBeLessThanOrEqual(2);
  });
});
