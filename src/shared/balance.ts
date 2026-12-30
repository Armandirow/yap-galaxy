export const LINK_MAX = 260;
export const CLEARANCE = 14;
export const ABSENT_MS = 86_400_000;

export const CELL = 120;
export const JITTER = 20;
/** Cells run from -GRID to GRID - 1 on each axis. */
export const GRID = 4096;
export const REACH = 260;
/** Clicks to unlock a star, one entry per distance band from the centre; past the table they multiply. */
export const UNLOCK_BAND = 240;
export const UNLOCK_TABLE = [3, 10, 50, 300, 2000, 12_000];
export const UNLOCK_GROWTH = 6;
/** Starlight a second is this times (stars on the loop - 2) squared: cutting a loop up always pays less. */
export const PRODUCTION = 0.2;
/** No star asks for more, so that click counts stay exact integers. */
export const UNLOCK_CAP = 1e12;
export const HARVEST_RING = 600;
export const LINK_DIVISOR = 12;
export const OFFLINE = { rate: 0.5, capMs: 28_800_000 };
/** Progress below one click is counted in millionths. */
export const MICRO = 1_000_000;

/** A level costs cost * 3^(level - 1). */
export const BUILDINGS = {
  pulsar: { cost: 100, levels: 20 },
  prism: { cost: 150, levels: 3 },
  spindle: { cost: 250, levels: 3 },
  booster: { cost: 200, levels: 3 },
};
/** A click generator fires this often, with this many clicks at level one, doubling per level. */
export const PULSE_MS = 5000;
export const PULSE_CLICKS = 5;
/** Production a booster level adds to each structure sharing a star with it. */
export const BOOST_STEP = 0.25;

export const STARS_PER_STELLAR = 50;
/** Highest level of each upgrade. Reaching a level costs that many stellar. */
export const UPGRADES = { click: 10, auto: 10, yield: 10, reach: 10, start: 5 };
