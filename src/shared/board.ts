import type { RunRecord, World } from './types.ts';

export interface BoardRow { team: string; prestiges: number; current: RunRecord; best: RunRecord }

/** Stars a team must have opened in one run to be listed. */
const LISTED_FROM = 10;

export function boardRow(world: World): BoardRow | null {
  if (world.best.unlocked < LISTED_FROM) return null;
  return {
    team: world.teamName,
    prestiges: world.prestiges,
    current: {
      unlocked: world.runUnlocked,
      largest: Math.max(0, ...Object.values(world.structures).map((s) => s.stars.length)),
      players: world.runPlayers.length,
    },
    best: world.best,
  };
}
