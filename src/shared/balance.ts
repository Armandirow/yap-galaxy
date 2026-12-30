export const LINK_MAX = 260;
export const CLEARANCE = 14;
export const ABSENT_MS = 86_400_000;

export const CELL = 120;
export const JITTER = 20;
/** Cells run from -GRID to GRID - 1 on each axis. */
export const GRID = 4096;
export const REACH = 260;
/** Clicks to unlock a star, one entry per distance band from the centre; past the table they multiply. */
export const UNLOCK_BAND = 360;
export const UNLOCK_TABLE = [3, 10, 50];
export const UNLOCK_GROWTH = 4;
/** No star asks for more, so that click counts stay exact integers. */
export const UNLOCK_CAP = 1e12;
export const HARVEST_RING = 600;
export const LINK_DIVISOR = 8;
export const OFFLINE = { rate: 0.5, capMs: 28_800_000 };
/** Progress below one click is counted in millionths. */
export const MICRO = 1_000_000;
