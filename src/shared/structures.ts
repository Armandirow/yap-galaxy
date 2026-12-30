import type { Pt } from './geometry.ts';
import { inPolygon, signedArea, structurePoints } from './links.ts';
import { starAt, starsIn } from './map.ts';
import type { Link, Star, StarId, World } from './types.ts';

export interface Face { stars: StarId[]; links: number[] }

/** Exact angular order of two directions, from the positive x axis upwards in angle. */
function byAngle(a: Pt, b: Pt): number {
  const half = (p: Pt) => (p.y > 0 || (p.y === 0 && p.x > 0) ? 0 : 1);
  return half(a) - half(b) || b.x * a.y - a.x * b.y;
}

/** The boundary of the face left of u→v: at each star, take the next link clockwise from the one arrived by. */
function walk(around: Map<StarId, StarId[]>, u: StarId, v: StarId): StarId[] {
  const stars: StarId[] = [];
  let [from, to] = [u, v];
  do {
    stars.push(from);
    const list = around.get(to)!;
    const next = list[(list.indexOf(from) + list.length - 1) % list.length]!;
    [from, to] = [to, next];
  } while (from !== u || to !== v);
  return stars;
}

/** Drops dead-end excursions (x, y, x becomes x), including ones that wrap round the end. */
function withoutSpurs(cycle: StarId[]): StarId[] {
  const out: StarId[] = [];
  for (const star of cycle) {
    if (out.length >= 2 && out[out.length - 2] === star) out.pop();
    else out.push(star);
  }
  let start = 0;
  let end = out.length;
  while (end - start >= 2) {
    if (out[end - 2] === out[start]) end -= 2;
    else if (out[end - 1] === out[start + 1]) start += 2;
    else break;
  }
  return out.slice(start, end);
}

/** Cuts a closed walk at repeated stars into simple loops. */
function loops(cycle: StarId[]): StarId[][] {
  const found: StarId[][] = [];
  const stack: StarId[] = [];
  for (const star of cycle) {
    const seen = stack.indexOf(star);
    if (seen >= 0) found.push(stack.splice(seen, stack.length - seen, star).slice());
    else stack.push(star);
  }
  found.push(stack);
  return found;
}

const hasEdge = (loop: StarId[], u: StarId, v: StarId): boolean =>
  loop.some((star, i) => star === u && loop[(i + 1) % loop.length] === v);

/** Links lying within a loop without being part of it: dead ends pointing inward and loose pieces. */
export function linksInside(world: World, face: Face): Link[] {
  const poly = face.stars.map((id) => starAt(world.seed, id)!);
  const own = new Set(face.links);
  return Object.values(world.links).filter((l) => {
    if (own.has(l.id)) return false;
    const a = starAt(world.seed, l.a)!;
    const b = starAt(world.seed, l.b)!;
    // Links cannot cross the loop, so the middle tells which side the whole of it is on.
    return inPolygon({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, poly);
  });
}

/** The stars strictly inside a loop that are still locked. */
export function lockedStars(world: World, stars: StarId[]): Star[] {
  const poly = stars.map((id) => starAt(world.seed, id)!);
  const xs = poly.map((p) => p.x);
  const ys = poly.map((p) => p.y);
  return starsIn(world.seed, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys))
    .filter((star) => world.stars[star.id]?.u !== 1 && inPolygon(star, poly));
}

/** How many locked stars a new link between a and b would close a structure around. */
export function lockedInside(world: World, a: StarId, b: StarId): number {
  const id = -1; // never used by a real link
  world.links[id] = { id, a: Math.min(a, b), b: Math.max(a, b), by: '', paid: 0 };
  try {
    const inside = newFaces(world, id).flatMap((face) => lockedStars(world, face.stars).map((star) => star.id));
    return new Set(inside).size;
  } finally {
    delete world.links[id];
  }
}

/** The structures closed by a link already in `world.links`. */
export function newFaces(world: World, linkId: number): Face[] {
  const added = world.links[linkId]!;
  const around = new Map<StarId, StarId[]>();
  const linkOf = new Map<string, number>();
  const join = (from: StarId, to: StarId, link: number) => {
    const list = around.get(from);
    if (list) list.push(to);
    else around.set(from, [to]);
    linkOf.set(`${from}:${to}`, link);
  };
  for (const l of Object.values(world.links)) {
    join(l.a, l.b, l.id);
    join(l.b, l.a, l.id);
  }
  const point = (id: StarId) => starAt(world.seed, id)!;
  for (const [star, list] of around) {
    const at = point(star);
    const way = (id: StarId) => ({ x: point(id).x - at.x, y: point(id).y - at.y });
    list.sort((a, b) => byAngle(way(a), way(b)));
  }

  const existing = Object.values(world.structures);
  const key = (ids: StarId[]) => [...ids].sort((a, b) => a - b).join();
  const taken = new Set(existing.map((s) => key(s.stars)));
  const faces: Face[] = [];

  for (const [u, v] of [[added.a, added.b], [added.b, added.a]] as const) {
    const stars = loops(withoutSpurs(walk(around, u, v))).find((l) => l.length >= 3 && hasEdge(l, u, v));
    if (!stars || taken.has(key(stars))) continue;
    const poly = stars.map(point);
    if (signedArea(poly) <= 0) continue;
    const overlaps = existing.some((s) => structurePoints(world, s).some((p) => inPolygon(p, poly)));
    if (overlaps) continue;
    taken.add(key(stars));
    faces.push({ stars, links: stars.map((s, i) => linkOf.get(`${s}:${stars[(i + 1) % stars.length]!}`)!) });
  }
  return faces;
}
