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

/** Starlight per second. */
export function structureRate(world: World, s: Structure): number {
  return PRODUCTION * (s.stars.length - 2) ** 2 * (s.weavers >= 2 ? 1.5 : 1) * (1 + 0.25 * world.upgrades.yield) *
    (1 + 0.5 * sum(levels(s, 'prism'))) * (1 + BOOST_STEP * boost(world, s));
}

export function production(world: World): number {
  return sum(Object.values(world.structures).map((s) => structureRate(world, s)));
}

/** What the pool shows at a moment after the last simulation step. */
export function displayStarlight(world: World, atMs: number): number {
  const rate = world.connected.length > 0 ? 1 : OFFLINE.rate;
  return world.starlight + (production(world) * rate * Math.max(0, atMs - world.simAt)) / 1000;
}
