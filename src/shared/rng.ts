function mix(h: number, value: number): number {
  // Fold in both halves so large values such as timestamps still differ.
  for (const part of [value >>> 0, Math.floor(value / 0x100000000) >>> 0]) {
    h = Math.imul(h ^ part, 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    h ^= h >>> 16;
  }
  return h >>> 0;
}

/** Deterministic generator in [0, 1): mulberry32 over a hash of the seed and salts. */
export function rng(seed: number, ...salt: number[]): () => number {
  let a = [seed, ...salt].reduce(mix, 0x9e3779b9);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}
