import type { UpgradeId } from './types.ts';

export const SKY = { w: 1600, h: 1000 };
export const MIN_STAR_DIST = 90;
export const LINK_MAX = 260;
export const LINK_MAX_STEP = 40;
export const CLEARANCE = 14;
export const STAR_RATE = 0.2;
export const STAR_COST_BASE = 10;
export const STAR_COST_GROWTH = 1.25;
export const LINK_COST_GROWTH = 1.12;
export const BONUS: Record<number, number> = { 3: 0.5, 4: 0.8, 5: 1.2, 6: 1.6, 7: 2, 8: 2.5 };
export const TWO_WEAVERS = 1.5;
export const MULT_CAP = 5;
export const UPGRADES: Record<UpgradeId, { base: number; growth: number; max: number }> = {
  brighter: { base: 500, growth: 8, max: 10 },
  longer: { base: 300, growth: 6, max: 5 },
  keen: { base: 100, growth: 5, max: 6 },
};
export const COMET = { minMs: 90_000, maxMs: 150_000, durationMs: 12_000 };
export const COLLAPSE_SHARE = 0.6;
export const VOTE_MS = 30_000;
export const ABSENT_MS = 86_400_000;

export const CELL = 120;
export const JITTER = 20;
/** Cells run from -GRID to GRID - 1 on each axis. */
export const GRID = 4096;
export const REACH = 260;
export const UNLOCK_BASE = 3;
export const UNLOCK_SCALE = 300;
export const HARVEST_RING = 600;
export const LINK_DIVISOR = 8;
export const OFFLINE = { rate: 0.5, capMs: 28_800_000 };
export const MICRO = 1_000_000;
