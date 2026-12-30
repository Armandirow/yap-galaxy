import { CELL, GRID, JITTER, UNLOCK_BAND, UNLOCK_CAP, UNLOCK_GROWTH, UNLOCK_TABLE } from './balance.ts';
import { rng } from './rng.ts';
import type { Magnitude, Star, StarId } from './types.ts';

const SIDE = GRID * 2;

export const starId = (i: number, j: number): StarId => (i + GRID) * SIDE + (j + GRID);

export function cellOf(id: StarId): { i: number; j: number } {
  return { i: Math.floor(id / SIDE) - GRID, j: (id % SIDE) - GRID };
}

// Positions never change for a seed, so remembering them is safe; the cap only bounds memory.
const known = new Map<number, Map<StarId, Star>>();
let remembered = 0;

/** The star of a cell, or null outside the grid. */
export function starAt(seed: number, id: StarId): Star | null {
  if (!Number.isInteger(id) || id < 0 || id >= SIDE * SIDE) return null;
  let sky = known.get(seed);
  const found = sky?.get(id);
  if (found) return found;
  if (remembered >= 200_000) {
    known.clear();
    remembered = 0;
    sky = undefined;
  }
  if (!sky) known.set(seed, (sky = new Map()));
  const { i, j } = cellOf(id);
  const random = rng(seed, id);
  const jitter = () => Math.floor(random() * (2 * JITTER + 1)) - JITTER;
  const x = i * CELL + jitter();
  const y = j * CELL + jitter();
  const roll = random();
  const mag: Magnitude = roll < 0.7 ? 1 : roll < 0.92 ? 2 : 4;
  const star = { id, x, y, mag };
  sky.set(id, star);
  remembered++;
  return star;
}

/** Every star positioned inside the rectangle. */
export function starsIn(seed: number, x0: number, y0: number, x1: number, y1: number): Star[] {
  const first = (v: number) => Math.max(-GRID, Math.ceil((v - JITTER) / CELL));
  const last = (v: number) => Math.min(GRID - 1, Math.floor((v + JITTER) / CELL));
  const found: Star[] = [];
  for (let i = first(x0); i <= last(x1); i++) {
    for (let j = first(y0); j <= last(y1); j++) {
      const star = starAt(seed, starId(i, j))!;
      if (star.x >= x0 && star.x <= x1 && star.y >= y0 && star.y <= y1) found.push(star);
    }
  }
  return found;
}

export const distFromCentre = (star: Star): number => Math.sqrt(star.x * star.x + star.y * star.y);

export function clicksNeeded(star: Star): number {
  const band = Math.floor(distFromCentre(star) / UNLOCK_BAND);
  const last = UNLOCK_TABLE.length - 1;
  if (band <= last) return UNLOCK_TABLE[band]!;
  return Math.min(UNLOCK_CAP, UNLOCK_TABLE[last]! * UNLOCK_GROWTH ** (band - last));
}

const START: [number, number][] = [[0, 0], [1, 0], [0, 1]];

/** Further cells ring by ring, nearest first within a ring. */
const RINGS: [number, number][] = [1, 2].flatMap((r) => {
  const ring: [number, number][] = [];
  for (let i = -r; i <= r; i++) {
    for (let j = -r; j <= r; j++) {
      if (Math.max(Math.abs(i), Math.abs(j)) === r && !START.some(([a, b]) => a === i && b === j)) ring.push([i, j]);
    }
  }
  return ring.sort((a, b) => a[0] ** 2 + a[1] ** 2 - b[0] ** 2 - b[1] ** 2 || a[1] - b[1] || a[0] - b[0]);
});

export function startStars(startLevel: number): StarId[] {
  return [...START, ...RINGS.slice(0, 4 * startLevel)].map(([i, j]) => starId(i, j));
}
