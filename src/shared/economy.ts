import { CHARGE_PER_STAR, CHARGE_REACH, HARVEST_RING, OFFLINE } from './balance.ts';
import { distFromCentre } from './map.ts';
import type { BuildingKind, Star, Structure, World } from './types.ts';

const PULSAR_REACH = 120;

const levels = (s: Structure, kind: BuildingKind): number[] =>
  s.buildings.filter((b) => b.kind === kind).map((b) => b.level);
const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);

export const clickPower = (world: World): number => 2 ** world.upgrades.click;

export function harvestValue(world: World, star: Star): number {
  return star.mag * (1 + Math.floor(distFromCentre(star) / HARVEST_RING)) * clickPower(world);
}

/** Starlight per second. */
export function structureRate(world: World, s: Structure): number {
  return 0.1 * s.stars.length ** 1.5 * (s.weavers >= 2 ? 1.5 : 1) * (1 + 0.25 * world.upgrades.yield) *
    (1 + 0.5 * sum(levels(s, 'prism')));
}

export function production(world: World): number {
  return sum(Object.values(world.structures).map((s) => structureRate(world, s)));
}

/** Micro-clicks per millisecond at the full (someone connected) rate. */
export function chargeRate(world: World, s: Structure): number {
  return (s.stars.length * CHARGE_PER_STAR * 2 ** world.upgrades.auto * (2 + sum(levels(s, 'pulsar')))) / 2;
}

export function chargeReach(s: Structure): number {
  return CHARGE_REACH + PULSAR_REACH * Math.max(0, ...levels(s, 'pulsar'));
}

/** What the pool shows at a moment after the last simulation step. */
export function displayStarlight(world: World, atMs: number): number {
  const rate = world.connected.length > 0 ? 1 : OFFLINE.rate;
  return world.starlight + (production(world) * rate * Math.max(0, atMs - world.simAt)) / 1000;
}
