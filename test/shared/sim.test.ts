import { describe, expect, it } from 'vitest';
import { clickPower, displayStarlight, harvestValue, production } from '../../src/shared/economy.ts';
import { clicksNeeded, distFromCentre, startStars } from '../../src/shared/map.ts';
import { linkCost } from '../../src/shared/links.ts';
import { lockedInside } from '../../src/shared/structures.ts';
import { advance, apply, createWorld, join, leave, repair } from '../../src/shared/sim.ts';
import type { Action, World } from '../../src/shared/types.ts';
import { addLink, addStructure, at, id, player, unlock, world } from './fixture.ts';

const HOUR = 3_600_000;
const act = (w: World, action: Action, playerId = 'p1', now = w.simAt) => apply(w, action, { playerId, now });
const must = (w: World, action: Action, playerId = 'p1', now = w.simAt) => {
  const result = act(w, action, playerId, now);
  if (!result.ok) throw new Error(result.error);
  return result;
};
const error = (result: ReturnType<typeof act>) => (result.ok ? null : result.error);
const click = (star: number): Action => ({ t: 'click', star });
const link = (a: number, b: number): Action => ({ t: 'link', a, b });

const [A, B, C] = [id(0, 0), id(1, 0), id(0, 1)];

/** A world with a triangle woven by the rules over the three starting stars. */
function triangle(weavers: string[] = ['p1', 'p1', 'p1']): World {
  const w = world();
  unlock(w, A, B, C);
  [[A, B], [B, C], [C, A]].forEach(([a, b], i) => must(w, link(a!, b!), weavers[i]));
  return w;
}

describe('createWorld', () => {
  it('starts with three unlocked stars and nothing else', () => {
    const w = createWorld(5, 1000, 'Team ABCD');
    expect(Object.keys(w.stars).map(Number).sort()).toEqual([...startStars(0)].sort());
    expect(Object.values(w.stars).every((s) => s.u === 1)).toBe(true);
    expect([w.starlight, w.runUnlocked, w.simAt, w.teamName]).toEqual([0, 0, 1000, 'Team ABCD']);
  });
});

describe('clicking', () => {
  const locked = id(-1, 0);

  it('unlocks a neighbour after the clicks it needs', () => {
    const w = createWorld(1, 0, 't');
    w.connected = ['p1'];
    const needed = clicksNeeded(at(w, -1, 0));
    for (let i = 1; i < needed; i++) must(w, click(locked));
    expect(w.stars[locked]).toEqual({ p: needed - 1, f: 0, u: 0 });
    const last = must(w, click(locked));
    expect(w.stars[locked]).toEqual({ p: needed, f: 0, u: 1 });
    expect(w.runUnlocked).toBe(1);
    expect(w.best.unlocked).toBe(1);
    expect(last.events.map((e) => e.t)).toEqual(['clicked', 'unlocked']);
  });

  it('lets two players fill the same star', () => {
    const w = world();
    const needed = clicksNeeded(at(w, -1, 0));
    unlock(w, A);
    for (let i = 0; i < needed; i++) must(w, click(locked), i % 2 ? 'p2' : 'p1');
    expect(w.stars[locked]!.u).toBe(1);
    expect(w.runPlayers.sort()).toEqual(['p1', 'p2']);
    expect(w.best.players).toBe(2);
  });

  it('refuses a locked star out of reach', () => {
    const w = world();
    unlock(w, A);
    expect(error(act(w, click(id(5, 0))))).toBe('too_far');
    w.upgrades.reach = 20;
    expect(error(act(w, click(id(5, 0))))).toBeNull();
  });

  it('refuses a missing star and an unlocked, unlinked one', () => {
    const w = createWorld(1, 0, 't');
    expect(error(act(w, click(-4)))).toBe('no_star');
    expect(error(act(w, click(A)))).toBe('unlinked');
  });

  it('earns by magnitude, distance ring and click power on a linked star', () => {
    const w = world({ starlight: 0 });
    const far = id(6, 0);
    addLink(w, far, id(7, 0));
    const star = at(w, 6, 0);
    expect(Math.floor(distFromCentre(star) / 600)).toBe(1);
    expect(harvestValue(w, star)).toBe(star.mag * 2);
    const result = must(w, click(far));
    expect(w.starlight).toBe(star.mag * 2);
    expect(result.events).toContainEqual({ t: 'earned', star: far, by: 'p1', amount: star.mag * 2 });
    w.upgrades.click = 3;
    expect(clickPower(w)).toBe(8);
    expect(harvestValue(w, star)).toBe(star.mag * 16);
  });
});

describe('linking', () => {
  it('gives the first link free and leaves the world alone when too poor', () => {
    const w = createWorld(1, 0, 't');
    w.connected = ['p1'];
    must(w, link(A, B));
    expect(Object.values(w.links)).toMatchObject([{ a: A, b: B, by: 'p1', paid: 0 }]);
    const before = structuredClone(w);
    expect(error(act(w, link(B, C)))).toBe('poor');
    expect(w).toEqual(before);
  });

  it('charges the link cost', () => {
    const w = world();
    unlock(w, A, B, C);
    must(w, link(A, B));
    const cost = linkCost(w, B, C);
    must(w, link(B, C));
    expect(w.starlight).toBe(1000 - cost);
  });

  it('turns a triangle into a structure that produces', () => {
    const w = triangle();
    const [structure] = Object.values(w.structures);
    expect(structure!.weavers).toBe(1);
    expect(production(w)).toBeCloseTo(0.2);
    expect(w.best.largest).toBe(3);
  });

  it('pays half again when two players wove it', () => {
    expect(production(triangle(['p1', 'p2', 'p1']))).toBeCloseTo(0.3);
  });

  it('refunds half a link and dissolves the structures on it', () => {
    const w = triangle();
    const made = Object.values(w.links).find((l) => l.paid > 0)!;
    const funds = w.starlight;
    w.structures[Object.keys(w.structures)[0]!]!.buildings = [{ kind: 'prism', level: 1, spent: 150 }];
    const result = must(w, { t: 'unravel', link: made.id });
    expect(w.starlight).toBe(funds + made.paid / 2 + 150);
    expect(w.structures).toEqual({});
    expect(result.events.map((e) => e.t)).toEqual(['unravelled', 'dissolved']);
    expect([...result.changes.links]).toEqual([made.id]);
    expect(result.changes.structures.size).toBe(1);
  });

  it('lets only the weaver unravel until they have been gone a day', () => {
    const w = world();
    const made = addLink(w, A, B, 'p1');
    expect(error(act(w, { t: 'unravel', link: made.id }, 'p2'))).toBe('not_yours');
    w.connected = ['p2'];
    expect(error(act(w, { t: 'unravel', link: made.id }, 'p2', 86_400_000))).toBeNull();
    expect(error(act(w, { t: 'unravel', link: 999 }))).toBe('no_link');
  });

  it('answers not_ready for what stage two brings, and renames the team', () => {
    const w = world();
    expect(error(act(w, { t: 'prestige' }))).toBe('not_ready');
    must(w, { t: 'name', name: '  Weavers  ' });
    expect(w.teamName).toBe('Weavers');
    expect(error(act(w, { t: 'name', name: '   ' }))).toBe('not_ready');
  });
});

describe('time passing', () => {
  it('pays for structures and never clicks a star by itself', () => {
    const w = triangle();
    const stars = structuredClone(w.stars);
    const funds = w.starlight;
    const step = advance(w, HOUR);
    expect(w.stars).toEqual(stars);
    expect(step.changes.stars.size).toBe(0);
    expect(w.starlight).toBeCloseTo(funds + production(w) * 3600);
  });

  it('runs at half speed with nobody connected, for eight hours at most', () => {
    const w = triangle();
    const funds = w.starlight;
    leave(w, 'p1', 0);
    leave(w, 'p2', 0);
    advance(w, 30 * HOUR);
    expect(w.starlight).toBeCloseTo(funds + production(w) * 4 * 3600);
    expect(w.away!.earned).toBeCloseTo(production(w) * 4 * 3600);
    expect(w.simAt).toBe(30 * HOUR);
  });

  it('ignores a clock that goes backwards', () => {
    const w = triangle();
    advance(w, 5000);
    const before = structuredClone(w);
    advance(w, 4000);
    expect(w).toEqual(before);
  });

  it('extrapolates the pool from the last step', () => {
    const w = triangle();
    expect(displayStarlight(w, 10_000)).toBeCloseTo(w.starlight + production(w) * 10);
  });
});

describe('join and leave', () => {
  it('seats a player with a free colour and records what changed', () => {
    const w = createWorld(1, 0, 't');
    const first = join(w, { id: 'a', name: 'Ada' }, 0);
    join(w, { id: 'b', name: 'Bo' }, 0);
    expect(w.connected).toEqual(['a', 'b']);
    expect(w.players.a!.color).not.toBe(w.players.b!.color);
    expect([...first.changes.players]).toEqual(['a']);
    expect(first.changes.meta).toBe(true);
    expect(first.events).toEqual([{ t: 'join', by: 'a' }]);
    expect(join(w, { id: 'a', name: 'Ada' }, 0).events).toEqual([]);
  });

  it('reports what was made while everyone was away', () => {
    const w = triangle();
    w.players = { p1: player('p1', 0) };
    w.connected = ['p1'];
    leave(w, 'p1', 0);
    const back = join(w, { id: 'p1', name: 'p1' }, 2 * HOUR);
    expect(back.away!.ms).toBe(2 * HOUR);
    expect(back.away!.amount).toBeCloseTo((production(w) * 2 * HOUR) / 2000);
    expect(back.events).toEqual([{ t: 'join', by: 'p1' }]);
    expect(w.away).toBeNull();
  });
});

describe('roster', () => {
  it('holds 24 players, forgetting whoever has been gone longest', () => {
    const w = createWorld(1, 0, 't');
    for (let n = 0; n < 24; n++) {
      join(w, { id: `p${n}`, name: 'x' }, n * 1000);
      leave(w, `p${n}`, n * 1000 + 500);
    }
    join(w, { id: 'p0', name: 'x' }, 30_000);
    const step = join(w, { id: 'new', name: 'x' }, 40_000);
    expect(Object.keys(w.players)).toHaveLength(24);
    expect(w.players.p1).toBeUndefined();
    expect(w.players.p0 && w.players.new).toBeDefined();
    expect([...step.changes.players].sort()).toEqual(['new', 'p1']);
  });
});

describe('nothing is left inside a structure', () => {
  const ring = [id(0, 0), id(1, 0), id(2, 0), id(2, 1), id(2, 2), id(1, 2), id(0, 2), id(0, 1)];
  const centre = id(1, 1);

  /** A ring of eight stars one link short of closing, around an unlocked centre. */
  function almost(): World {
    const w = world();
    unlock(w, centre, ...ring);
    for (let i = 0; i < ring.length - 1; i++) addLink(w, ring[i]!, ring[i + 1]!, 'p2');
    return w;
  }
  const close = link(ring[7]!, ring[0]!);
  const pairs = (w: World) => Object.values(w.links).map((l) => `${l.a}-${l.b}`);

  it('removes a dead end pointing inward and refunds all of it', () => {
    const w = almost();
    const spur = addLink(w, ring[1]!, centre, 'p2', 40);
    const cost = linkCost(w, ring[7]!, ring[0]!);
    const step = must(w, close);
    expect(Object.keys(w.structures)).toHaveLength(1);
    expect(pairs(w)).toHaveLength(8);
    expect(w.links[spur.id]).toBeUndefined();
    expect(w.starlight).toBe(1000 - cost + 40);
    expect(step.changes.links.has(spur.id)).toBe(true);
    expect(step.events).toContainEqual({ t: 'unravelled', a: spur.a, b: spur.b, by: 'p1' });
  });

  it('removes links inside that touch nothing on the loop', () => {
    const w = world();
    const big = [
      id(0, 0), id(1, 0), id(2, 0), id(3, 0), id(3, 1), id(3, 2), id(3, 3), id(2, 3), id(1, 3), id(0, 3),
      id(0, 2), id(0, 1),
    ];
    unlock(w, ...big, id(1, 1), id(2, 1), id(1, 2), id(2, 2));
    for (let i = 0; i < big.length - 1; i++) addLink(w, big[i]!, big[i + 1]!);
    const island = addLink(w, id(1, 1), id(2, 1), 'p2', 7);
    must(w, link(big[11]!, big[0]!));
    expect(Object.keys(w.structures)).toHaveLength(1);
    expect(w.links[island.id]).toBeUndefined();
  });

  it('cleans a saved world that still has them', () => {
    const w = world();
    addStructure(w, ring);
    const spur = addLink(w, ring[1]!, centre, 'p2', 40);
    expect(repair(w)).toBe(true);
    expect(w.links[spur.id]).toBeUndefined();
    expect(w.starlight).toBe(1040);
    expect(Object.keys(w.structures)).toHaveLength(1);
    expect(repair(w)).toBe(false);
  });

  it('leaves links outside alone', () => {
    const w = almost();
    const outside = addLink(w, ring[2]!, id(3, 0), 'p2');
    unlock(w, id(3, 0));
    must(w, close);
    expect(w.links[outside.id]).toBeDefined();
  });
});

describe('a loop cannot close around locked stars', () => {
  const big = [
    id(0, 0), id(1, 0), id(2, 0), id(3, 0), id(3, 1), id(3, 2), id(3, 3), id(2, 3), id(1, 3), id(0, 3),
    id(0, 2), id(0, 1),
  ];
  const inner = [id(1, 1), id(2, 1), id(1, 2), id(2, 2)];
  const close = link(big[11]!, big[0]!);

  function almost(): World {
    const w = world();
    unlock(w, ...big);
    for (let i = 0; i < big.length - 1; i++) addLink(w, big[i]!, big[i + 1]!);
    return w;
  }

  it('refuses the closing link, says how many, and changes nothing', () => {
    const w = almost();
    unlock(w, inner[0]!);
    const before = structuredClone(w);
    expect(lockedInside(w, big[11]!, big[0]!)).toBe(3);
    expect(error(act(w, close))).toBe('locked_inside');
    expect(w).toEqual(before);
  });

  it('allows it once every inner star is open', () => {
    const w = almost();
    unlock(w, ...inner);
    expect(lockedInside(w, big[11]!, big[0]!)).toBe(0);
    must(w, close);
    expect(Object.keys(w.structures)).toHaveLength(1);
  });

  it('counts nothing for a link that closes no loop', () => {
    expect(lockedInside(almost(), big[0]!, big[1]!)).toBe(0);
  });

  it('opens the stars inside structures saved before the rule', () => {
    const w = world();
    addStructure(w, big);
    unlock(w, inner[0]!);
    expect(repair(w)).toBe(true);
    for (const star of inner) expect(w.stars[star]!.u).toBe(1);
    expect(w.runUnlocked).toBe(3);
  });
});
