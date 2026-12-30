import { BOOST_STEP, HARVEST_RING, OFFLINE, PRODUCTION } from './balance.ts';
import { distFromCentre } from './map.ts';
import type { BuildingKind, Star, Structure, World } from './types.ts';

const levels = (s: Structure, kind: BuildingKind): number[] =>
  s.buildings.filter((b) => b.kind === kind).map((b) => b.level);
const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);

export const clickPower = (world: World): number => 2 ** world.upgrades.click;

export function harvestValue(world: World, star: Star): number {
  return star.mag * (1 + Math.floor(distFromCentre(star) / HARVEST_RING)) * clickPower(world);
}

/** Booster levels on the other structures that share a star with this one. */
function boost(world: World, s: Structure): number {
  let total = 0;
  for (const other of Object.values(world.structures)) {
    const level = sum(levels(other, 'booster'));
    if (level > 0 && other.id !== s.id && other.stars.some((star) => s.stars.includes(star))) total += level;
  }
  return total;
}

const size = (stars: number): number => (stars - 2) ** 2;

/**
 * What each structure keeps of its size bonus. Loops that share stars count those stars twice, so a
 * group of them is scaled down to what one loop around all its stars would make, never more.
 */
export function shares(world: World): Map<number, number> {
  const all = Object.values(world.structures);
  const parent = new Map<number, number>(all.map((s) => [s.id, s.id]));
  const root = (id: number): number => {
    let at = id;
    while (parent.get(at) !== at) {
      parent.set(at, parent.get(parent.get(at)!)!);
      at = parent.get(at)!;
    }
    return at;
  };
  const owner = new Map<number, number>();
  for (const s of all) {
    for (const star of s.stars) {
      const other = owner.get(star);
      if (other === undefined) owner.set(star, s.id);
      else parent.set(root(s.id), root(other));
    }
  }
  const stars = new Map<number, number>();
  for (const id of owner.values()) stars.set(root(id), (stars.get(root(id)) ?? 0) + 1);
  const sizes = new Map<number, number>();
  for (const s of all) sizes.set(root(s.id), (sizes.get(root(s.id)) ?? 0) + size(s.stars.length));
  return new Map(all.map((s) => [s.id, Math.min(1, size(stars.get(root(s.id))!) / sizes.get(root(s.id))!)]));
}

/** Starlight per second. */
export function structureRate(world: World, s: Structure, kept = shares(world)): number {
  return PRODUCTION * size(s.stars.length) * (kept.get(s.id) ?? 1) * (s.weavers >= 2 ? 1.5 : 1) * (1 + 0.25 * world.upgrades.yield) *
    (1 + 0.5 * sum(levels(s, 'prism'))) * (1 + BOOST_STEP * boost(world, s));
}

export function production(world: World): number {
  const kept = shares(world);
  return sum(Object.values(world.structures).map((s) => structureRate(world, s, kept)));
}

/** What the pool shows at a moment after the last simulation step. */
export function displayStarlight(world: World, atMs: number): number {
  const rate = world.connected.length > 0 ? 1 : OFFLINE.rate;
  return world.starlight + (production(world) * rate * Math.max(0, atMs - world.simAt)) / 1000;
}
