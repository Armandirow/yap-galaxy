import { STARS_PER_STELLAR, UPGRADES } from './balance.ts';
import { clicksNeeded, starAt, startStars } from './map.ts';
import type { UpgradeId, World } from './types.ts';

export const stellarGain = (world: World): number => Math.floor(Math.sqrt(world.runUnlocked / STARS_PER_STELLAR));

/** Stars a run needs before it gives this much stellar. */
export const starsFor = (gain: number): number => gain ** 2 * STARS_PER_STELLAR;

export const upgradeCost = (world: World, upgrade: UpgradeId): number | null =>
  world.upgrades[upgrade] >= UPGRADES[upgrade] ? null : world.upgrades[upgrade] + 1;

/** The stars a new sky starts with, already open. */
export function startingSky(seed: number, startLevel: number): World['stars'] {
  const stars: World['stars'] = {};
  for (const id of startStars(startLevel)) stars[id] = { p: clicksNeeded(starAt(seed, id)!), f: 0, u: 1 };
  return stars;
}
