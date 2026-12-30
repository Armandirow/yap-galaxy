import {
  COLLAPSE_SHARE, LINK_COST_GROWTH, OFFLINE, STAR_COST_BASE, STAR_COST_GROWTH, STAR_RATE, UPGRADES,
} from './balance.ts';
import { starMultiplier } from './constellations.ts';
import { dist } from './geometry.ts';
import type { RoomState, UpgradeId } from './types.ts';

/** Starlight per second at the full (someone connected) rate. */
export function production(state: RoomState): number {
  let sum = 0;
  for (const s of state.stars) if (s.lit) sum += STAR_RATE * s.mag * starMultiplier(state, s.id);
  return sum * 2 ** state.upgrades.brighter * (1 + 0.5 * state.novas);
}

export function harvestValue(state: RoomState, starId: number): number {
  return (state.stars[starId]?.mag ?? 0) * 3 ** state.upgrades.keen;
}

export function lightCost(state: RoomState): number {
  const lit = state.stars.filter((s) => s.lit).length;
  return STAR_COST_BASE * STAR_COST_GROWTH ** (lit + 1 - 3);
}

export function linkCost(state: RoomState, a: number, b: number): number {
  return Math.ceil(dist(state.stars[a]!, state.stars[b]!) / 10) * LINK_COST_GROWTH ** state.links.length;
}

export function upgradeCost(state: RoomState, id: UpgradeId): number {
  return UPGRADES[id].base * UPGRADES[id].growth ** state.upgrades[id];
}

export function weaveProgress(state: RoomState): { woven: number; total: number; needed: number } {
  const woven = new Set(state.constellations.flatMap((c) => c.stars)).size;
  return { woven, total: state.stars.length, needed: Math.ceil(COLLAPSE_SHARE * state.stars.length) };
}

/** What the pool shows at a moment after the last simulation step. */
export function displayStarlight(state: RoomState, atMs: number): number {
  const rate = state.connected.length > 0 ? 1 : OFFLINE.rate;
  return state.starlight + (production(state) * rate * Math.max(0, atMs - state.simAt)) / 1000;
}
