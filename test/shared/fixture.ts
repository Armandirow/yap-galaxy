import { starAt, starId } from '../../src/shared/map.ts';
import type { Link, PlayerInfo, Star, Structure, World } from '../../src/shared/types.ts';

export const id = (i: number, j: number) => starId(i, j);

export function player(pid: string, color: number): PlayerInfo {
  return { id: pid, name: pid, color, lastSeenAt: 0, lastSeq: 0 };
}

export function world(overrides: Partial<World> = {}): World {
  return {
    schemaVersion: 2, seed: 1, teamName: 'Team TEST', starlight: 1000, simAt: 0, nextId: 1000,
    stars: {}, links: {}, structures: {},
    players: { p1: player('p1', 0), p2: player('p2', 1) }, connected: ['p1', 'p2'], away: null,
    stellar: 0, upgrades: { click: 0, auto: 0, yield: 0, reach: 0, start: 0 }, prestiges: 0,
    runUnlocked: 0, runPlayers: [], best: { unlocked: 0, largest: 0, players: 0 },
    ...overrides,
  };
}

export const at = (w: World, i: number, j: number): Star => starAt(w.seed, id(i, j))!;

export function unlock(w: World, ...ids: number[]): void {
  for (const s of ids) w.stars[s] = { p: 0, f: 0, u: 1 };
}

/** Adds a link without any rule check, unlocking its ends. */
export function addLink(w: World, a: number, b: number, by = 'p1', paid = 10): Link {
  unlock(w, a, b);
  const link = { id: w.nextId++, a: Math.min(a, b), b: Math.max(a, b), by, paid };
  w.links[link.id] = link;
  return link;
}

/** A structure as the rules would record it, links included. */
export function addStructure(w: World, stars: number[], by = 'p1'): Structure {
  const links = stars.map((s, k) => {
    const next = stars[(k + 1) % stars.length]!;
    const found = Object.values(w.links).find((l) => l.a === Math.min(s, next) && l.b === Math.max(s, next));
    return (found ?? addLink(w, s, next, by)).id;
  });
  const structure: Structure = { id: w.nextId++, stars, links, weavers: 1, target: null, buildings: [] };
  w.structures[structure.id] = structure;
  return structure;
}
