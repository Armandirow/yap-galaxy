import { describe, expect, it } from 'vitest';
import { noteFor } from '../../src/client/audio/scale.ts';

const ROOT = 220;
const PENTATONIC = [0, 2, 4, 7, 9];

describe('noteFor', () => {
  const ys = Array.from({ length: 1001 }, (_, y) => y);

  it('never goes up in pitch further down the sky', () => {
    for (let y = 1; y <= 1000; y++) expect(noteFor(y)).toBeLessThanOrEqual(noteFor(y - 1));
  });

  it('only plays pentatonic notes over three octaves', () => {
    const semitones = new Set(ys.map((y) => {
      const exact = 12 * Math.log2(noteFor(y) / ROOT);
      expect(exact).toBeCloseTo(Math.round(exact), 6);
      return Math.round(exact);
    }));
    for (const s of semitones) expect(PENTATONIC).toContain(s % 12);
    expect(semitones.size).toBe(15);
    expect(Math.max(...semitones)).toBeLessThan(36);
    expect(noteFor(-50)).toBe(noteFor(0));
    expect(noteFor(2000)).toBe(noteFor(1000));
  });
});
