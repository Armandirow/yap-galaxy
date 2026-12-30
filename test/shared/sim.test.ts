import { describe, expect, it } from 'vitest';
import { STAR_COST_BASE, STAR_COST_GROWTH } from '../../src/shared/balance.ts';
import { displayStarlight, linkCost, lightCost, production, weaveProgress } from '../../src/shared/economy.ts';
import { advance, apply, createRoom, join, leave } from '../../src/shared/sim.ts';
import type { Action, RoomState } from '../../src/shared/types.ts';
import { fixture, link, star } from './fixture.ts';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const stars = () => [
  star(0, 0, 0), star(1, 200, 0), star(2, 100, 120),
  star(3, 100, -120, false, 4), star(4, 100, 240), star(5, 400, 400),
];

function run(state: RoomState, action: Action, playerId = 'p1', now = state.simAt) {
  const result = apply(state, action, { playerId, now });
  if (!result.ok) throw new Error(result.error);
  return result;
}
const refusal = (state: RoomState, action: Action, playerId = 'p1', now = state.simAt) => {
  const result = apply(state, action, { playerId, now });
  return result.ok ? null : result.error;
};
/** p1 weaves 0-1 and 0-2, p2 closes 1-2. */
function triangle(start = fixture(stars())) {
  let s = run(start, { t: 'link', a: 0, b: 1 }).state;
  s = run(s, { t: 'link', a: 2, b: 0 }).state;
  return run(s, { t: 'link', a: 1, b: 2 }, 'p2');
}

describe('createRoom', () => {
  it('starts empty, with a sky and no one connected', () => {
    const s = createRoom(7, 500);
    expect(s).toMatchObject({ starlight: 0, connected: [], away: null, simAt: 500, skyIndex: 0 });
    expect(s.stars).toHaveLength(24);
  });
});

describe('light and harvest', () => {
  it('lights a star and charges lightCost', () => {
    const s = fixture(stars().map((x) => (x.id > 2 ? { ...x, lit: false } : x)));
    expect(lightCost(s)).toBeCloseTo(STAR_COST_BASE * STAR_COST_GROWTH);
    const { state, events } = run(s, { t: 'light', star: 3 });
    expect(state.stars[3]!.lit).toBe(true);
    expect(state.starlight).toBeCloseTo(1000 - STAR_COST_BASE * STAR_COST_GROWTH);
    expect(events).toEqual([{ t: 'lit', star: 3, by: 'p1' }]);
    expect(s.stars[3]!.lit).toBe(false);
    expect(refusal(state, { t: 'light', star: 3 })).toBe('already_lit');
  });

  it('refuses lighting without funds', () => {
    expect(refusal(fixture(stars(), { starlight: 0 }), { t: 'light', star: 3 })).toBe('poor');
  });

  it('pays magnitude times the harvest multiplier for a lit star', () => {
    const s = fixture([star(0, 0, 0, true, 4), star(1, 100, 0, false)], { upgrades: { brighter: 0, longer: 0, keen: 1 } });
    expect(run(s, { t: 'harvest', star: 0 }).state.starlight).toBe(1012);
    expect(refusal(s, { t: 'harvest', star: 1 })).toBe('unlit');
    expect(refusal(s, { t: 'harvest', star: 9 })).toBe('no_star');
  });
});

describe('linking', () => {
  it('charges, records what was paid, and weaves a two-colour triangle', () => {
    const s = fixture(stars());
    const first = run(s, { t: 'link', a: 1, b: 0 });
    expect(first.state.links[0]).toMatchObject({ a: 0, b: 1, by: 'p1', paid: 20 });
    expect(first.state.starlight).toBe(980);
    const { state, events } = triangle(s);
    expect(state.constellations).toHaveLength(1);
    expect(state.constellations[0]!.links).toHaveLength(3);
    expect(events.map((e) => e.t)).toEqual(['woven', 'constellation']);
    expect(events[1]).toMatchObject({ weavers: 2 });
    expect(weaveProgress(state)).toEqual({ woven: 3, total: 6, needed: 4 });
  });

  it('refuses the second spender and never goes negative', () => {
    const s = fixture(stars(), { starlight: linkCost(fixture(stars()), 0, 1) });
    const after = run(s, { t: 'link', a: 0, b: 1 }).state;
    expect(refusal(after, { t: 'link', a: 0, b: 2 }, 'p2')).toBe('poor');
    expect(after.starlight).toBeGreaterThanOrEqual(0);
  });

  it('refuses the second of two crossing links', () => {
    const s = fixture([star(0, 0, 0), star(1, 200, 0), star(2, 100, 100), star(3, 100, -100)]);
    const after = run(s, { t: 'link', a: 0, b: 1 }).state;
    expect(refusal(after, { t: 'link', a: 2, b: 3 }, 'p2')).toBe('crosses');
  });
});

describe('unravel', () => {
  it('refunds half and dissolves the constellation', () => {
    const woven = triangle().state;
    const first = woven.links[0]!;
    const { state, events } = run(woven, { t: 'unravel', link: first.id });
    expect(state.starlight).toBeCloseTo(woven.starlight + first.paid / 2);
    expect(state.links).toHaveLength(2);
    expect(state.constellations).toHaveLength(0);
    expect(events).toEqual([{ t: 'unravelled', a: 0, b: 1, by: 'p1' }]);
    expect(refusal(state, { t: 'unravel', link: first.id })).toBe('no_link');
  });

  it('is only for the creator until they have been away a day', () => {
    const s = fixture(stars(), { links: [link(10, 0, 1)] });
    expect(refusal(s, { t: 'unravel', link: 10 }, 'p2')).toBe('not_yours');
    const gone = leave(s, 'p1', 0).state;
    expect(refusal(gone, { t: 'unravel', link: 10 }, 'p2', DAY - 1)).toBe('not_yours');
    expect(refusal(gone, { t: 'unravel', link: 10 }, 'p2', DAY)).toBeNull();
  });
});

describe('time', () => {
  it('earns the same in one advance of an hour as in 3600 of a second', () => {
    const s = triangle().state;
    let stepped = s;
    for (let i = 1; i <= 3600; i++) stepped = advance(stepped, i * 1000).state;
    expect(stepped.starlight / advance(s, HOUR).state.starlight).toBeCloseTo(1, 9);
    expect(displayStarlight(s, HOUR)).toBeCloseTo(advance(s, HOUR).state.starlight);
  });

  it('earns half while empty, capped at eight hours', () => {
    const empty = leave(leave(fixture(stars(), { starlight: 0 }), 'p1', 0).state, 'p2', 0).state;
    const rate = production(empty);
    expect(advance(empty, 2 * HOUR).state.starlight).toBeCloseTo(rate * 7200 * 0.5);
    let late = advance(empty, 6 * HOUR).state;
    late = advance(late, 20 * HOUR).state;
    expect(late.starlight).toBeCloseTo(rate * 8 * 3600 * 0.5);
    expect(late.away!.earned).toBeCloseTo(late.starlight);
  });

  it('changes nothing when time runs backwards', () => {
    const s = fixture(stars(), { simAt: 10_000 });
    const { state } = advance(s, 5_000);
    expect(state.starlight).toBe(1000);
    expect(state.simAt).toBe(10_000);
  });
});

describe('join and leave', () => {
  const room = () => createRoom(1, 0);
  const enter = (s: RoomState, id: string, now = 0) => join(s, { id, name: id }, now);

  it('hands out distinct colours and lets a returning player keep theirs', () => {
    let s = enter(enter(room(), 'a').state, 'b').state;
    expect([s.players.a!.color, s.players.b!.color]).toEqual([0, 1]);
    s = leave(s, 'a', 0).state;
    s = enter(s, 'c').state;
    expect(s.players.c!.color).toBe(2);
    expect(enter(s, 'a').state.players.a!.color).toBe(0);
  });

  it('reuses an absent colour only when all six are taken, and moves a returner whose colour is held', () => {
    let s = room();
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) s = enter(s, id).state;
    s = leave(s, 'b', 0).state;
    s = enter(s, 'g').state;
    expect(s.players.g!.color).toBe(1);
    s = leave(s, 'c', 0).state;
    expect(enter(s, 'b').state.players.b!.color).toBe(2);
  });

  it('reports what was earned while empty, once, after at least a minute', () => {
    let s = leave(enter(room(), 'a').state, 'a', 0).state;
    expect(enter(s, 'a', 30_000).away).toBeNull();
    const back = enter(s, 'a', 120_000);
    expect(back.away!.ms).toBe(120_000);
    expect(back.away!.amount).toBeCloseTo(back.state.starlight);
    expect(back.state.away).toBeNull();
    s = enter(back.state, 'b', 130_000).state;
    expect(leave(s, 'a', 140_000).state.away).toBeNull();
    expect(leave(s, 'a', 140_000).events).toEqual([{ t: 'leave', by: 'a' }]);
  });
});
