import { describe, expect, it } from 'vitest';
import { generateSky } from '../../src/shared/sky.ts';

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe('generateSky', () => {
  it('builds valid skies', () => {
    for (let seed = 1; seed <= 50; seed++) for (const k of [0, 1, 3, 5, 9]) {
      const s = generateSky(seed, k);
      expect(s).toHaveLength(Math.min(24 + 8 * k, 64));
      expect(s.map((x) => x.id)).toEqual(s.map((_, i) => i));
      expect(s.filter((x) => x.lit).map((x) => x.id)).toEqual([0, 1, 2]);
      for (const a of s) for (const b of s) if (a.id < b.id) expect(dist(a, b)).toBeGreaterThanOrEqual(90);
      for (const [a, b] of [[0, 1], [1, 2], [0, 2]]) expect(dist(s[a!]!, s[b!]!)).toBeLessThanOrEqual(200);
      expect(generateSky(seed, k)).toEqual(s);
    }
  });

  it('keeps every star inside the margin and within growth range of an earlier one', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const s = generateSky(seed, 9);
      for (const a of s) {
        expect(a.x).toBeGreaterThanOrEqual(40);
        expect(a.x).toBeLessThanOrEqual(1560);
        expect(a.y).toBeGreaterThanOrEqual(40);
        expect(a.y).toBeLessThanOrEqual(960);
        if (a.id > 2) expect(s.slice(0, a.id).some((b) => dist(a, b) <= 200)).toBe(true);
      }
    }
  });

  it('weights magnitudes roughly 70/22/8', () => {
    const mags: number[] = [];
    for (let seed = 1; seed <= 200; seed++) mags.push(...generateSky(seed, 0).map((s) => s.mag));
    const share = (m: number) => mags.filter((x) => x === m).length / mags.length;
    expect(share(1)).toBeGreaterThanOrEqual(0.65);
    expect(share(1)).toBeLessThanOrEqual(0.75);
    expect(share(4)).toBeGreaterThanOrEqual(0.05);
    expect(share(4)).toBeLessThanOrEqual(0.11);
  });
});
