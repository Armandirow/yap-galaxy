import { BONUS, CLEARANCE, LINK_MAX, LINK_MAX_STEP, MULT_CAP, TWO_WEAVERS } from './balance.ts';
import { dist, distToSegment, segmentsCross } from './geometry.ts';
import type { Constellation, ErrorCode, Link, RoomState } from './types.ts';

export function maxLinkLength(state: RoomState): number {
  return LINK_MAX + LINK_MAX_STEP * state.upgrades.longer;
}

/** Why stars a and b cannot be linked, ignoring funds; null when they can. */
export function linkProblem(state: RoomState, a: number, b: number): ErrorCode | null {
  const from = state.stars[a];
  const to = state.stars[b];
  if (!from || !to) return 'no_star';
  if (a === b) return 'same_star';
  if (!from.lit || !to.lit) return 'unlit';
  if (state.links.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))) return 'exists';
  if (dist(from, to) > maxLinkLength(state)) return 'too_long';
  if (state.stars.some((s) => s.id !== a && s.id !== b && distToSegment(s, from, to) < CLEARANCE)) return 'blocked';
  const crosses = state.links.some(
    (l) =>
      l.a !== a && l.a !== b && l.b !== a && l.b !== b &&
      segmentsCross(from, to, state.stars[l.a]!, state.stars[l.b]!),
  );
  return crosses ? 'crosses' : null;
}

/** The shape a new a-b link would close: the shortest existing path from a to b. Call before adding the link. */
export function findCycle(links: Link[], a: number, b: number): { stars: number[]; links: number[] } | null {
  const neighbours = new Map<number, { star: number; link: number }[]>();
  const add = (from: number, to: number, link: number) => {
    const list = neighbours.get(from);
    if (list) list.push({ star: to, link });
    else neighbours.set(from, [{ star: to, link }]);
  };
  for (const l of links) {
    add(l.a, l.b, l.id);
    add(l.b, l.a, l.id);
  }
  for (const list of neighbours.values()) list.sort((x, y) => x.star - y.star);

  const parent = new Map<number, { star: number; link: number } | null>([[a, null]]);
  const queue = [a];
  for (let i = 0; i < queue.length && !parent.has(b); i++) {
    for (const next of neighbours.get(queue[i]!) ?? []) {
      if (parent.has(next.star)) continue;
      parent.set(next.star, { star: queue[i]!, link: next.link });
      queue.push(next.star);
    }
  }
  if (!parent.has(b)) return null;

  const stars = [b];
  const used: number[] = [];
  for (let step = parent.get(b); step; step = parent.get(step.star)) {
    stars.unshift(step.star);
    used.unshift(step.link);
  }
  return stars.length >= 3 && stars.length <= 8 ? { stars, links: used } : null;
}

export function weavers(state: RoomState, c: Constellation): number {
  return new Set(state.links.filter((l) => c.links.includes(l.id)).map((l) => l.by)).size;
}

export function bonus(state: RoomState, c: Constellation): number {
  return (BONUS[c.stars.length] ?? 0) * (weavers(state, c) >= 2 ? TWO_WEAVERS : 1);
}

export function starMultiplier(state: RoomState, starId: number): number {
  let sum = 1;
  for (const c of state.constellations) if (c.stars.includes(starId)) sum += bonus(state, c);
  return Math.min(MULT_CAP, sum);
}
