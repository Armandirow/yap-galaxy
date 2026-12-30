import { BUILDINGS, PULSE_CLICKS } from './balance.ts';
import type { BuildingKind, Structure, World } from './types.ts';

export const slotsOf = (stars: number): number => Math.min(5, Math.floor(stars / 3));

/** What it costs to reach a level. */
export const levelCost = (kind: BuildingKind, level: number): number => BUILDINGS[kind].cost * 3 ** (level - 1);

export const hasGenerator = (s: Structure): boolean => s.buildings.some((b) => b.kind === 'pulsar');

/** Clicks a structure's generators send with each pulse. */
export function generatorPower(world: World, s: Structure): number {
  let power = 0;
  for (const b of s.buildings) if (b.kind === 'pulsar') power += PULSE_CLICKS * 2 ** (b.level - 1);
  return power * 2 ** world.upgrades.auto;
}
