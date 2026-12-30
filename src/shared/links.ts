import { CLEARANCE, LINK_DIVISOR, LINK_MAX } from './balance.ts';
import { dist, distToSegment, segmentsCross, type Pt } from './geometry.ts';
import { starAt, starsIn } from './map.ts';
import type { ErrorCode, StarId, Structure, World } from './types.ts';

const REACH_STEP = 20;
const SPINDLE_STEP = 60;

export const structurePoints = (world: World, structure: Structure): Pt[] =>
  structure.stars.map((id) => starAt(world.seed, id)!);

/** Stars with at least one link. */
export function linkedStars(world: World): Set<StarId> {
  const linked = new Set<StarId>();
  for (const link of Object.values(world.links)) linked.add(link.a).add(link.b);
  return linked;
}

export function linkLength(world: World, a: StarId, b: StarId): number {
  return dist(starAt(world.seed, a)!, starAt(world.seed, b)!);
}

export function maxLength(world: World, a: StarId, b: StarId): number {
  let spindle = 0;
  for (const s of Object.values(world.structures)) {
    if (s.buildings.length === 0 || (!s.stars.includes(a) && !s.stars.includes(b))) continue;
    for (const building of s.buildings) {
      if (building.kind === 'spindle') spindle = Math.max(spindle, building.level);
    }
  }
  return LINK_MAX + REACH_STEP * world.upgrades.reach + SPINDLE_STEP * spindle;
}

export function linkCost(world: World, a: StarId, b: StarId): number {
  if (Object.keys(world.links).length === 0) return 0;
  return Math.ceil((linkLength(world, a, b) / 10) * (1 + linkedStars(world).size / LINK_DIVISOR) ** 2);
}

export function signedArea(poly: Pt[]): number {
  let twice = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    twice += a.x * b.y - b.x * a.y;
  }
  return twice / 2;
}

/** Strictly inside: a point on the boundary is outside. */
export function inPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const turn = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (turn === 0 && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x) &&
      p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y)) return false;
    if (a.y > p.y !== b.y > p.y && p.x < a.x + ((p.y - a.y) * (b.x - a.x)) / (b.y - a.y)) inside = !inside;
  }
  return inside;
}

/** Why stars a and b cannot be linked, ignoring funds; null when they can. */
export function linkProblem(world: World, a: StarId, b: StarId): ErrorCode | null {
  const from = starAt(world.seed, a);
  const to = starAt(world.seed, b);
  if (!from || !to) return 'no_star';
  if (a === b) return 'same_star';
  if (world.stars[a]?.u !== 1 || world.stars[b]?.u !== 1) return 'locked';
  const links = Object.values(world.links);
  const low = Math.min(a, b);
  const high = Math.max(a, b);
  if (links.some((l) => l.a === low && l.b === high)) return 'exists';
  if (dist(from, to) > maxLength(world, a, b)) return 'too_long';

  const near = starsIn(
    world.seed,
    Math.min(from.x, to.x) - CLEARANCE, Math.min(from.y, to.y) - CLEARANCE,
    Math.max(from.x, to.x) + CLEARANCE, Math.max(from.y, to.y) + CLEARANCE,
  );
  if (near.some((s) => s.id !== a && s.id !== b && distToSegment(s, from, to) < CLEARANCE)) return 'blocked';
  const crosses = links.some(
    (l) =>
      l.a !== a && l.a !== b && l.b !== a && l.b !== b &&
      segmentsCross(from, to, starAt(world.seed, l.a)!, starAt(world.seed, l.b)!),
  );
  if (crosses) return 'crosses';
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const inside = Object.values(world.structures).some((s) => inPolygon(middle, structurePoints(world, s)));
  return inside ? 'inside' : null;
}
