export const LINK_MAX = 260;
export const CLEARANCE = 14;
export const ABSENT_MS = 86_400_000;

export const CELL = 120;
export const JITTER = 20;
/** Cells run from -GRID to GRID - 1 on each axis. */
export const GRID = 4096;
export const REACH = 260;
/** How far from its perimeter a structure can click a locked star. */
export const CHARGE_REACH = 480;
/** Millionths of a click per millisecond for each perimeter star: 80 is N/12.5 clicks a second. Keep it even. */
export const CHARGE_PER_STAR = 80;
/** Clicks to unlock a star, one entry per distance band from the centre; past the table they multiply. */
export const UNLOCK_BAND = 360;
export const UNLOCK_TABLE = [3, 10, 50];
export const UNLOCK_GROWTH = 4;
/** No star asks for more, so that click counts stay exact integers. */
export const UNLOCK_CAP = 1e12;
export const HARVEST_RING = 600;
export const LINK_DIVISOR = 12;
export const OFFLINE = { rate: 0.5, capMs: 28_800_000 };
/** Progress below one click is counted in millionths. */
export const MICRO = 1_000_000;
