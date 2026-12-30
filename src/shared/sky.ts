import { MIN_STAR_DIST, SKY } from './balance.ts';
import { dist, distToSegment, type Pt } from './geometry.ts';
import { rng } from './rng.ts';
import type { Magnitude, Star } from './types.ts';

const MARGIN = 40;
const GROW_MAX = 200;
const START_SPREAD = 115;
const START_CLEARANCE = 14;

function startingTriangle(random: () => number): [Pt, Pt, Pt] {
  const point = (): Pt => {
    const angle = random() * Math.PI * 2;
    const radius = Math.sqrt(random()) * START_SPREAD;
    return { x: SKY.w / 2 + Math.cos(angle) * radius, y: SKY.h / 2 + Math.sin(angle) * radius };
  };
  for (;;) {
    const p: [Pt, Pt, Pt] = [point(), point(), point()];
    const sides = [dist(p[0], p[1]), dist(p[1], p[2]), dist(p[0], p[2])];
    const open =
      distToSegment(p[0], p[1], p[2]) > START_CLEARANCE &&
      distToSegment(p[1], p[0], p[2]) > START_CLEARANCE &&
      distToSegment(p[2], p[0], p[1]) > START_CLEARANCE;
    if (open && sides.every((s) => s >= MIN_STAR_DIST && s <= GROW_MAX)) return p;
  }
}

/** Every star after the first three grows from an earlier one, so each sky is connected within link range. */
export function generateSky(seed: number, skyIndex: number): Star[] {
  const random = rng(seed, skyIndex, 1);
  const count = Math.min(24 + 8 * skyIndex, 64);
  const points: Pt[] = startingTriangle(random);
  while (points.length < count) {
    const from = points[Math.floor(random() * points.length)]!;
    const angle = random() * Math.PI * 2;
    const radius = MIN_STAR_DIST + random() * (GROW_MAX - MIN_STAR_DIST);
    const p = { x: from.x + Math.cos(angle) * radius, y: from.y + Math.sin(angle) * radius };
    if (p.x < MARGIN || p.x > SKY.w - MARGIN || p.y < MARGIN || p.y > SKY.h - MARGIN) continue;
    if (points.some((q) => dist(p, q) < MIN_STAR_DIST)) continue;
    points.push(p);
  }
  return points.map((p, id) => {
    const roll = random();
    const mag: Magnitude = roll < 0.7 ? 1 : roll < 0.92 ? 2 : 4;
    return { id, x: p.x, y: p.y, mag, lit: id < 3 };
  });
}
