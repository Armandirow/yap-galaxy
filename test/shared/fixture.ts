import type { Link, PlayerInfo, RoomState, Star } from '../../src/shared/types.ts';

export function star(id: number, x: number, y: number, lit = true, mag: 1 | 2 | 4 = 1): Star {
  return { id, x, y, mag, lit };
}

export function link(id: number, a: number, b: number, by = 'p1', paid = 10): Link {
  return { id, a: Math.min(a, b), b: Math.max(a, b), by, paid };
}

export function player(id: string, color: number): PlayerInfo {
  return { id, name: id, color, lastSeenAt: 0, lastSeq: 0 };
}

export function fixture(stars: Star[], overrides: Partial<RoomState> = {}): RoomState {
  return {
    schemaVersion: 1, seed: 1, skyIndex: 0, starlight: 1000,
    stars, links: [], constellations: [],
    upgrades: { brighter: 0, longer: 0, keen: 0 }, novas: 0, nextId: 1000,
    players: { p1: player('p1', 0), p2: player('p2', 1) }, connected: ['p1', 'p2'],
    simAt: 0, away: null,
    comet: null, nextCometAt: Number.MAX_SAFE_INTEGER, cometCount: 0,
    vote: null, remnants: [],
    ...overrides,
  };
}
